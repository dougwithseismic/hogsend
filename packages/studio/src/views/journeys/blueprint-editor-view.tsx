import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  Controls,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  type EdgeTypes,
  Handle,
  MarkerType,
  type Node,
  type NodeProps,
  type NodeTypes,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from "@xyflow/react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Clock,
  Flag,
  Mail,
  Maximize2,
  Play,
  Plus,
  Radio,
  Save,
  ShieldCheck,
  Trash2,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { EventPicker } from "@/components/event-picker";
import { ErrorState, TableSkeleton } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import {
  type BlueprintDetail,
  type BlueprintDurationInput,
  type BlueprintValidationIssue,
  type CreateBlueprintBody,
  createBlueprint,
  enableBlueprint,
  getBlueprint,
  getBlueprintGraph,
  getTargetingCatalog,
  type JourneyGraph,
  type JourneyGraphEdge,
  type JourneyGraphNode,
  type JourneyGraphNodeType,
  listTemplates,
  qk,
  type TargetingEventName,
  type TargetingIdName,
  type TemplateCatalogEntry,
  type UpdateBlueprintBody,
  updateBlueprint,
  validateBlueprint,
} from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { buildEdgePath, layoutGraph, type XY } from "./flow-layout";

// ---------------------------------------------------------------------------
// Step model & graph compiler
// ---------------------------------------------------------------------------

type DurationUnit = "minutes" | "hours" | "days";

type StepKind = "send" | "sleep" | "wait" | "checkpoint" | "trigger";

type BlueprintStepDraft =
  | {
      id: string;
      kind: "send";
      template: string;
      label: string;
      idempotencyLabel: string;
    }
  | {
      id: string;
      kind: "sleep";
      value: number;
      unit: DurationUnit;
      label: string;
    }
  | {
      id: string;
      kind: "wait";
      event: string;
      timeoutValue: number;
      timeoutUnit: DurationUnit;
      label: string;
    }
  | {
      id: string;
      kind: "checkpoint";
      label: string;
    }
  | {
      id: string;
      kind: "trigger";
      event: string;
      label: string;
    };

function slugifyId(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

/**
 * Execution-tier blueprintDurationSchema strictly allows only
 * { hours?, minutes?, seconds? } — convert days to hours * 24.
 */
function toDurationInput(
  value: number,
  unit: DurationUnit,
): BlueprintDurationInput {
  const safe = Number.isFinite(value) && value > 0 ? Math.round(value) : 1;
  if (unit === "days") return { hours: safe * 24 };
  if (unit === "hours") return { hours: safe };
  return { minutes: safe };
}

function fromDurationObject(
  d: Record<string, number> | null | undefined,
): { value: number; unit: DurationUnit } | null {
  if (!d) return null;
  if (typeof d.hours === "number" && d.hours > 0) {
    if (d.hours >= 24 && d.hours % 24 === 0) {
      return { value: d.hours / 24, unit: "days" };
    }
    return { value: d.hours, unit: "hours" };
  }
  if (typeof d.minutes === "number" && d.minutes > 0) {
    return { value: d.minutes, unit: "minutes" };
  }
  if (typeof d.seconds === "number" && d.seconds > 0) {
    return { value: Math.max(1, Math.round(d.seconds / 60)), unit: "minutes" };
  }
  return null;
}

function formatDurationLabel(value: number, unit: DurationUnit): string {
  const safe = Number.isFinite(value) && value > 0 ? Math.round(value) : 1;
  const singular = unit.replace(/s$/, "");
  return `${safe} ${safe === 1 ? singular : unit}`;
}

function compileBlueprintGraph(opts: {
  journeyId: string;
  triggerEvent: string;
  steps: BlueprintStepDraft[];
}): JourneyGraph {
  const journeyId = opts.journeyId.trim() || "untitled-blueprint";
  const nodes: JourneyGraphNode[] = [
    {
      id: "start",
      type: "start",
      title: opts.triggerEvent.trim() || "Trigger event",
      subtitle: opts.triggerEvent.trim() || "Select trigger event",
    },
  ];

  for (const step of opts.steps) {
    switch (step.kind) {
      case "send": {
        const idempotency = step.idempotencyLabel.trim();
        nodes.push({
          id: step.id,
          type: "send",
          title: step.label.trim() || `Send ${step.template || "email"}`,
          subtitle: step.template || undefined,
          meta: {
            template: step.template,
            ...(idempotency ? { idempotencyLabel: idempotency } : {}),
          },
        });
        break;
      }
      case "sleep": {
        const durLabel = formatDurationLabel(step.value, step.unit);
        nodes.push({
          id: step.id,
          type: "sleep",
          title: step.label.trim() || `Wait ${durLabel}`,
          subtitle: durLabel,
          meta: {
            duration: toDurationInput(step.value, step.unit),
          },
        });
        break;
      }
      case "wait": {
        const timeoutLabel = formatDurationLabel(
          step.timeoutValue,
          step.timeoutUnit,
        );
        nodes.push({
          id: step.id,
          type: "wait",
          title: step.label.trim() || `Wait for ${step.event || "event"}`,
          subtitle: `${step.event || "event"} · timeout ${timeoutLabel}`,
          meta: {
            event: step.event.trim(),
            timeout: toDurationInput(step.timeoutValue, step.timeoutUnit),
          },
        });
        break;
      }
      case "checkpoint": {
        nodes.push({
          id: step.id,
          type: "checkpoint",
          title: step.label.trim() || "Checkpoint",
          subtitle: step.id,
        });
        break;
      }
      case "trigger": {
        nodes.push({
          id: step.id,
          type: "trigger",
          title: step.label.trim() || `Emit ${step.event || "event"}`,
          subtitle: step.event.trim() || undefined,
          meta: {
            event: step.event.trim(),
          },
        });
        break;
      }
    }
  }

  nodes.push({
    id: "end",
    type: "end-completed",
    title: "Completed",
  });

  const edges: JourneyGraphEdge[] = [];
  for (let i = 0; i < nodes.length - 1; i++) {
    const source = nodes[i];
    const target = nodes[i + 1];
    if (!source || !target) continue;
    edges.push({
      id: `e_${i}_${source.id}_${target.id}`,
      source: source.id,
      target: target.id,
      kind: "default",
    });
  }

  return {
    journeyId,
    nodes,
    edges,
  };
}

function hydrateStepsFromGraph(graph: JourneyGraph): {
  steps: BlueprintStepDraft[];
  hasUnsupportedNodes: boolean;
} {
  // Walk in BFS/chain order from start node so the step list matches execution order.
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const outgoing = new Map<string, string[]>();
  for (const e of graph.edges) {
    const list = outgoing.get(e.source) ?? [];
    list.push(e.target);
    outgoing.set(e.source, list);
  }
  const ordered: JourneyGraphNode[] = [];
  const visited = new Set<string>();
  const startNode = graph.nodes.find((n) => n.type === "start");
  const queue = startNode ? [startNode.id] : [];
  while (queue.length > 0) {
    const currId = queue.shift();
    if (!currId || visited.has(currId)) continue;
    visited.add(currId);
    const node = byId.get(currId);
    if (node) ordered.push(node);
    for (const nextId of outgoing.get(currId) ?? []) {
      if (!visited.has(nextId)) queue.push(nextId);
    }
  }
  for (const node of graph.nodes) {
    if (!visited.has(node.id)) ordered.push(node);
  }

  const steps: BlueprintStepDraft[] = [];
  let hasUnsupportedNodes = false;
  for (const node of ordered) {
    if (
      node.type === "start" ||
      node.type === "end-completed" ||
      node.type === "end-exited" ||
      node.type === "end-failed"
    ) {
      continue;
    }
    if (node.type === "send") {
      steps.push({
        id: node.id,
        kind: "send",
        template: node.meta?.template ?? "",
        label: node.title,
        idempotencyLabel: node.meta?.idempotencyLabel ?? "",
      });
    } else if (node.type === "sleep") {
      const dur = fromDurationObject(node.meta?.duration) ?? {
        value: 24,
        unit: "hours" as const,
      };
      steps.push({
        id: node.id,
        kind: "sleep",
        value: dur.value,
        unit: dur.unit,
        label: node.title,
      });
    } else if (node.type === "wait") {
      const timeout = fromDurationObject(node.meta?.timeout) ?? {
        value: 3,
        unit: "days" as const,
      };
      steps.push({
        id: node.id,
        kind: "wait",
        event: node.meta?.event ?? "",
        timeoutValue: timeout.value,
        timeoutUnit: timeout.unit,
        label: node.title,
      });
    } else if (node.type === "checkpoint") {
      steps.push({
        id: node.id,
        kind: "checkpoint",
        label: node.title,
      });
    } else if (node.type === "trigger") {
      steps.push({
        id: node.id,
        kind: "trigger",
        event: node.meta?.event ?? "",
        label: node.title,
      });
    } else {
      hasUnsupportedNodes = true;
    }
  }
  return { steps, hasUnsupportedNodes };
}

function extractApiErrorInfo(error: unknown): {
  message: string;
  issues?: BlueprintValidationIssue[];
} {
  if (
    error instanceof ApiError &&
    error.body &&
    typeof error.body === "object"
  ) {
    const body = error.body as {
      error?: unknown;
      message?: unknown;
      issues?: unknown;
    };
    const msg =
      typeof body.error === "string"
        ? body.error
        : typeof body.message === "string"
          ? body.message
          : error.message;
    const issues = Array.isArray(body.issues)
      ? (body.issues as BlueprintValidationIssue[])
      : undefined;
    return { message: msg, issues };
  }
  return {
    message: error instanceof Error ? error.message : "Unexpected error.",
  };
}

// ---------------------------------------------------------------------------
// Live Read-Only Flow Preview (matches Studio's JourneyFlow visual language)
// ---------------------------------------------------------------------------

const NODE_STYLE: Record<JourneyGraphNodeType, { rail: string; kind: string }> =
  {
    start: { rail: "#3fb950", kind: "Start" },
    sleep: { rail: "#6e7681", kind: "Sleep" },
    sleepUntil: { rail: "#6e7681", kind: "Sleep until" },
    wait: { rail: "#f64838", kind: "Wait for event" },
    digest: { rail: "#39c5cf", kind: "Digest" },
    branch: { rail: "#f64838", kind: "Branch" },
    decision: { rail: "#f64838", kind: "Decision" },
    send: { rail: "#d29922", kind: "Email" },
    connector: { rail: "#8957e5", kind: "Connector" },
    checkpoint: { rail: "#58a6ff", kind: "Checkpoint" },
    trigger: { rail: "#f64838", kind: "Trigger" },
    capture: { rail: "#bc8cff", kind: "Capture" },
    "end-completed": { rail: "#3fb950", kind: "Completed" },
    "end-exited": { rail: "#6e7681", kind: "Exited" },
    "end-failed": { rail: "#da3633", kind: "Failed" },
    unknown: { rail: "#6e7681", kind: "Helper" },
  };

type PreviewNodeData = { node: JourneyGraphNode; hasIssue: boolean };
type PreviewFlowNode = Node<PreviewNodeData, "preview">;

function PreviewNode({ data }: NodeProps<PreviewFlowNode>) {
  const { node, hasIssue } = data;
  const style = NODE_STYLE[node.type];
  return (
    <div
      className={cn(
        "w-[240px] rounded-md border px-3 py-2 text-white/90 transition-colors",
        hasIssue
          ? "border-red-500/70 bg-red-500/[0.08]"
          : "border-hairline-faint bg-white/[0.02]",
      )}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-1.5 !w-1.5 !border-0 !bg-white/25"
      />
      <div className="flex items-center gap-1.5">
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: style.rail }}
        />
        <span className="eyebrow text-[11px] text-white/40">{style.kind}</span>
        {hasIssue ? (
          <span className="ml-auto rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] text-red-300">
            issue
          </span>
        ) : null}
      </div>
      <p
        className="mt-0.5 truncate text-[13px] font-medium leading-snug text-white/90"
        title={node.title}
      >
        {node.title}
      </p>
      {node.subtitle ? (
        <p
          className="truncate font-mono text-[11px] text-white/45"
          title={node.subtitle}
        >
          {node.subtitle}
        </p>
      ) : null}
      <Handle
        type="source"
        position={Position.Bottom}
        className="!h-1.5 !w-1.5 !border-0 !bg-white/25"
      />
    </div>
  );
}

type DagreEdgeData = { points?: XY[] };

function PreviewEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  markerEnd,
  style,
  label,
  data,
}: EdgeProps) {
  const { path, labelX, labelY } = buildEdgePath({
    points: (data as DagreEdgeData | undefined)?.points,
    sourceX,
    sourceY,
    targetX,
    targetY,
  });
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style} />
      {label ? (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-none absolute rounded bg-[#0a0606]/90 px-1.5 py-0.5 text-[11px] text-white/75"
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            }}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}

const previewNodeTypes: NodeTypes = { preview: PreviewNode };
const previewEdgeTypes: EdgeTypes = { dagre: PreviewEdge };

function LiveBlueprintFlowCanvas({
  graph,
  issueNodeIds,
}: {
  graph: JourneyGraph;
  issueNodeIds: Set<string>;
}) {
  const { fitView } = useReactFlow();
  const wrapRef = useRef<HTMLDivElement>(null);

  const layout = useMemo(
    () =>
      layoutGraph({
        nodes: graph.nodes.map((n) => ({ id: n.id, type: n.type })),
        edges: graph.edges.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
        })),
      }),
    [graph],
  );

  const rfNodes = useMemo<PreviewFlowNode[]>(
    () =>
      graph.nodes.map((node) => ({
        id: node.id,
        type: "preview",
        position: layout.positions[node.id] ?? { x: 0, y: 0 },
        data: { node, hasIssue: issueNodeIds.has(node.id) },
      })),
    [graph, layout, issueNodeIds],
  );

  const rfEdges = useMemo<Edge[]>(
    () =>
      graph.edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        ...(edge.label ? { label: edge.label } : {}),
        type: "dagre",
        data: { points: layout.edgePoints[edge.id] },
        style: { stroke: "rgba(255,255,255,0.22)", strokeWidth: 1.5 },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: "rgba(255,255,255,0.22)",
          width: 16,
          height: 16,
        },
      })),
    [graph, layout],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState(rfNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(rfEdges);

  useEffect(() => setNodes(rfNodes), [rfNodes, setNodes]);
  useEffect(() => setEdges(rfEdges), [rfEdges, setEdges]);

  useEffect(() => {
    if (rfNodes.length === 0) return;
    const raf = requestAnimationFrame(() => {
      fitView({ padding: 0.2, duration: 150 });
    });
    return () => cancelAnimationFrame(raf);
  }, [rfNodes, fitView]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    let raf = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (el.clientWidth > 0 && el.clientHeight > 0) {
          fitView({ padding: 0.2 });
        }
      });
    });
    observer.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [fitView]);

  return (
    <div ref={wrapRef} className="relative h-[520px] lg:h-[680px]">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={previewNodeTypes}
        edgeTypes={previewEdgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        minZoom={0.25}
        nodesDraggable={false}
        nodesConnectable={false}
        edgesFocusable={false}
        proOptions={{ hideAttribution: false }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1}
          color="rgba(255,255,255,0.09)"
        />
        <Controls showInteractive={false} />
      </ReactFlow>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="absolute right-2 top-2 z-10 bg-raised/80 backdrop-blur-sm"
        onClick={() => fitView({ padding: 0.2, duration: 150 })}
      >
        <Maximize2 className="h-3.5 w-3.5" />
        Fit
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step card editor
// ---------------------------------------------------------------------------

const STEP_META: Record<
  StepKind,
  { label: string; icon: typeof Mail; rail: string }
> = {
  send: { label: "Send Email", icon: Mail, rail: "#d29922" },
  sleep: { label: "Wait / Delay", icon: Clock, rail: "#6e7681" },
  wait: { label: "Wait for Event", icon: Radio, rail: "#f64838" },
  checkpoint: { label: "Checkpoint", icon: Flag, rail: "#58a6ff" },
  trigger: { label: "Trigger Event", icon: Zap, rail: "#f64838" },
};

function StepCard({
  step,
  index,
  total,
  templates,
  events,
  journeys,
  issues,
  onChange,
  onMove,
  onDelete,
}: {
  step: BlueprintStepDraft;
  index: number;
  total: number;
  templates: TemplateCatalogEntry[];
  events: TargetingEventName[];
  journeys: TargetingIdName[];
  issues: BlueprintValidationIssue[];
  onChange: (next: BlueprintStepDraft) => void;
  onMove: (delta: -1 | 1) => void;
  onDelete: () => void;
}) {
  const meta = STEP_META[step.kind];
  const Icon = meta.icon;

  return (
    <div
      className={cn(
        "rounded-lg border bg-white/[0.02] p-4 transition-colors",
        issues.length > 0 ? "border-red-500/50" : "border-hairline-faint",
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-hairline-faint pb-2.5">
        <div className="flex items-center gap-2">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: meta.rail }}
          />
          <Icon className="h-3.5 w-3.5 text-white/60" />
          <span className="text-xs font-medium text-white/80">
            {index + 1}. {meta.label}
          </span>
          <code className="rounded bg-white/[0.05] px-1.5 py-0.5 font-mono text-[10px] text-white/45">
            {step.id}
          </code>
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={index === 0}
            aria-label="Move step up"
            onClick={() => onMove(-1)}
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={index === total - 1}
            aria-label="Move step down"
            onClick={() => onMove(1)}
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-white/50 hover:text-red-400"
            aria-label="Delete step"
            onClick={onDelete}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="mt-3 space-y-3">
        {step.kind === "send" ? (
          <>
            <div className="space-y-1">
              <Label className="text-xs text-white/60">Email template</Label>
              <Select
                aria-label={`Step ${index + 1} template`}
                value={step.template}
                onChange={(e) =>
                  onChange({ ...step, template: e.target.value })
                }
              >
                <option value="">Select a template…</option>
                {templates.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.key} — {t.defaultSubject}
                  </option>
                ))}
                {step.template &&
                !templates.some((t) => t.key === step.template) ? (
                  <option value={step.template}>{step.template}</option>
                ) : null}
              </Select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs text-white/60">
                  Step label / subject note
                </Label>
                <Input
                  placeholder="e.g. Send welcome email"
                  value={step.label}
                  onChange={(e) => onChange({ ...step, label: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-white/60">
                  Idempotency label (optional)
                </Label>
                <Input
                  placeholder="e.g. welcome-v1"
                  value={step.idempotencyLabel}
                  onChange={(e) =>
                    onChange({ ...step, idempotencyLabel: e.target.value })
                  }
                />
              </div>
            </div>
          </>
        ) : step.kind === "sleep" ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label className="text-xs text-white/60">Duration</Label>
              <Input
                type="number"
                min={1}
                value={step.value}
                onChange={(e) =>
                  onChange({
                    ...step,
                    value: Math.max(1, Number(e.target.value) || 1),
                  })
                }
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-white/60">Unit</Label>
              <Select
                aria-label={`Step ${index + 1} duration unit`}
                value={step.unit}
                onChange={(e) =>
                  onChange({ ...step, unit: e.target.value as DurationUnit })
                }
              >
                <option value="minutes">Minutes</option>
                <option value="hours">Hours</option>
                <option value="days">Days</option>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-white/60">Label (optional)</Label>
              <Input
                placeholder={`Wait ${formatDurationLabel(step.value, step.unit)}`}
                value={step.label}
                onChange={(e) => onChange({ ...step, label: e.target.value })}
              />
            </div>
          </div>
        ) : step.kind === "wait" ? (
          <>
            <div className="space-y-1">
              <Label className="text-xs text-white/60">Event to wait for</Label>
              <EventPicker
                ariaLabel={`Step ${index + 1} wait event`}
                value={step.event}
                events={events}
                journeys={journeys}
                placeholder="e.g. feature.activated"
                allowCustom
                onChange={(next) => onChange({ ...step, event: next })}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label className="text-xs text-white/60">Timeout</Label>
                <Input
                  type="number"
                  min={1}
                  value={step.timeoutValue}
                  onChange={(e) =>
                    onChange({
                      ...step,
                      timeoutValue: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-white/60">Timeout unit</Label>
                <Select
                  aria-label={`Step ${index + 1} timeout unit`}
                  value={step.timeoutUnit}
                  onChange={(e) =>
                    onChange({
                      ...step,
                      timeoutUnit: e.target.value as DurationUnit,
                    })
                  }
                >
                  <option value="minutes">Minutes</option>
                  <option value="hours">Hours</option>
                  <option value="days">Days</option>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-white/60">
                  Label (optional)
                </Label>
                <Input
                  placeholder="Wait for activation"
                  value={step.label}
                  onChange={(e) => onChange({ ...step, label: e.target.value })}
                />
              </div>
            </div>
          </>
        ) : step.kind === "checkpoint" ? (
          <div className="space-y-1">
            <Label className="text-xs text-white/60">Checkpoint label</Label>
            <Input
              placeholder="e.g. Onboarding complete"
              value={step.label}
              onChange={(e) => onChange({ ...step, label: e.target.value })}
            />
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs text-white/60">Event to emit</Label>
              <EventPicker
                ariaLabel={`Step ${index + 1} trigger event`}
                value={step.event}
                events={events}
                journeys={journeys}
                placeholder="e.g. onboarding.nudged"
                allowCustom
                onChange={(next) => onChange({ ...step, event: next })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-white/60">Label (optional)</Label>
              <Input
                placeholder="Emit follow-up event"
                value={step.label}
                onChange={(e) => onChange({ ...step, label: e.target.value })}
              />
            </div>
          </div>
        )}

        {issues.length > 0 ? (
          <ul className="space-y-1 rounded border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-200">
            {issues.map((issue) => (
              <li
                key={`${issue.code}-${issue.path.join(".")}-${issue.message}`}
              >
                {issue.message}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main BlueprintEditorView (create + edit)
// ---------------------------------------------------------------------------

export function BlueprintEditorView({
  mode,
  blueprintId,
}: {
  mode: "create" | "edit";
  blueprintId?: string;
}) {
  const detailQuery = useQuery({
    queryKey: qk.blueprint(blueprintId ?? ""),
    queryFn: () => getBlueprint(blueprintId ?? ""),
    enabled: mode === "edit" && !!blueprintId,
  });

  const graphQuery = useQuery({
    queryKey: qk.blueprintGraph(blueprintId ?? ""),
    queryFn: () => getBlueprintGraph(blueprintId ?? ""),
    enabled: mode === "edit" && !!blueprintId,
  });

  if (mode === "edit") {
    if (detailQuery.isPending || graphQuery.isPending) {
      return (
        <div className="space-y-6">
          <BackLink />
          <TableSkeleton />
        </div>
      );
    }
    if (detailQuery.isError || graphQuery.isError) {
      return (
        <div className="space-y-6">
          <BackLink />
          <ErrorState
            error={detailQuery.error ?? graphQuery.error}
            onRetry={() => {
              void detailQuery.refetch();
              void graphQuery.refetch();
            }}
          />
        </div>
      );
    }
    const blueprint = detailQuery.data.blueprint;
    return (
      <BlueprintEditorForm
        key={blueprint.id}
        mode="edit"
        existing={blueprint}
        existingGraph={graphQuery.data.graph}
      />
    );
  }

  return <BlueprintEditorForm key="create" mode="create" />;
}

function BackLink({ blueprintId }: { blueprintId?: string }) {
  if (blueprintId) {
    return (
      <Link
        to="/journeys/blueprints/$blueprintId"
        params={{ blueprintId }}
        className="inline-flex items-center gap-1 text-sm text-white/50 hover:text-white/80"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to blueprint
      </Link>
    );
  }
  return (
    <Link
      to="/journeys"
      className="inline-flex items-center gap-1 text-sm text-white/50 hover:text-white/80"
    >
      <ArrowLeft className="h-4 w-4" />
      Journeys
    </Link>
  );
}

function BlueprintEditorForm({
  mode,
  existing,
  existingGraph,
}: {
  mode: "create" | "edit";
  existing?: BlueprintDetail;
  existingGraph?: JourneyGraph;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const templatesQuery = useQuery({
    queryKey: qk.templates,
    queryFn: listTemplates,
  });
  const catalogQuery = useQuery({
    queryKey: qk.targetingCatalog,
    queryFn: getTargetingCatalog,
  });

  const templates = templatesQuery.data?.templates ?? [];
  const events = catalogQuery.data?.events ?? [];
  const journeys = catalogQuery.data?.journeys ?? [];

  const hydrated = useMemo(
    () =>
      existingGraph
        ? hydrateStepsFromGraph(existingGraph)
        : { steps: [] as BlueprintStepDraft[], hasUnsupportedNodes: false },
    [existingGraph],
  );

  const existingSuppress = fromDurationObject(existing?.suppress);
  const existingEntryPeriod = fromDurationObject(existing?.entryPeriod);

  const [name, setName] = useState(existing?.name ?? "");
  const [slug, setSlug] = useState(existing?.id ?? "");
  const [slugTouched, setSlugTouched] = useState(mode === "edit");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [entryLimit, setEntryLimit] = useState<
    "once" | "once_per_period" | "unlimited"
  >(existing?.entryLimit ?? "once");
  const [entryPeriodValue, setEntryPeriodValue] = useState(
    existingEntryPeriod?.value ?? 7,
  );
  const [entryPeriodUnit, setEntryPeriodUnit] = useState<DurationUnit>(
    existingEntryPeriod?.unit ?? "days",
  );
  const [suppressEnabled, setSuppressEnabled] = useState(
    existingSuppress !== null,
  );
  const [suppressValue, setSuppressValue] = useState(
    existingSuppress?.value ?? 24,
  );
  const [suppressUnit, setSuppressUnit] = useState<DurationUnit>(
    existingSuppress?.unit ?? "hours",
  );
  const [triggerEvent, setTriggerEvent] = useState(
    existing?.triggerEvent ?? "",
  );
  const [exitEvents, setExitEvents] = useState<
    Array<{ id: string; event: string }>
  >(() =>
    (existing?.exitOn ?? []).map((e, i) => ({
      id: `exit_${i}_${e.event}`,
      event: e.event,
    })),
  );
  const exitSeqRef = useRef((existing?.exitOn?.length ?? 0) + 1);
  const [steps, setSteps] = useState<BlueprintStepDraft[]>(
    mode === "edit"
      ? hydrated.steps
      : [
          {
            id: "step_1",
            kind: "send",
            template: "",
            label: "Send welcome email",
            idempotencyLabel: "",
          },
        ],
  );
  const stepSeqRef = useRef(steps.length + 1);

  // Fill first template automatically on create once templates load.
  useEffect(() => {
    const firstTemplate = templates[0];
    if (mode !== "create" || !firstTemplate) return;
    setSteps((prev) => {
      if (
        prev.length === 1 &&
        prev[0]?.kind === "send" &&
        prev[0].template === ""
      ) {
        return [{ ...prev[0], template: firstTemplate.key }];
      }
      return prev;
    });
  }, [mode, templates]);

  const effectiveSlug =
    mode === "edit"
      ? (existing?.id ?? "")
      : slugTouched
        ? slug
        : slugifyId(name);

  const compiledGraph = useMemo(
    () =>
      compileBlueprintGraph({
        journeyId: effectiveSlug,
        triggerEvent,
        steps,
      }),
    [effectiveSlug, triggerEvent, steps],
  );

  // Live validation state
  const [validation, setValidation] = useState<{
    status: "idle" | "checking" | "valid" | "invalid";
    issues: BlueprintValidationIssue[];
  }>({ status: "idle", issues: [] });
  const [submitError, setSubmitError] = useState<string | null>(null);

  const runValidate = useMutation({
    mutationFn: (graph: JourneyGraph) => validateBlueprint(graph),
    onSuccess: (report) => {
      setValidation({
        status: report.valid ? "valid" : "invalid",
        issues: report.issues,
      });
    },
  });

  // Debounced live validation on graph edits.
  const validateMutateRef = useRef(runValidate.mutate);
  validateMutateRef.current = runValidate.mutate;
  useEffect(() => {
    if (!effectiveSlug) return;
    setValidation((prev) => ({ ...prev, status: "checking" }));
    const timer = setTimeout(() => {
      validateMutateRef.current(compiledGraph);
    }, 350);
    return () => clearTimeout(timer);
  }, [compiledGraph, effectiveSlug]);

  const issueNodeIds = useMemo(() => {
    const set = new Set<string>();
    for (const issue of validation.issues) {
      if (issue.nodeId) set.add(issue.nodeId);
    }
    return set;
  }, [validation.issues]);

  const addStep = (kind: StepKind) => {
    const id = `step_${stepSeqRef.current++}`;
    const defaultTpl = templates[0]?.key ?? "";
    const next: BlueprintStepDraft =
      kind === "send"
        ? {
            id,
            kind: "send",
            template: defaultTpl,
            label: defaultTpl ? `Send ${defaultTpl}` : "Send email",
            idempotencyLabel: "",
          }
        : kind === "sleep"
          ? { id, kind: "sleep", value: 24, unit: "hours", label: "" }
          : kind === "wait"
            ? {
                id,
                kind: "wait",
                event: "",
                timeoutValue: 3,
                timeoutUnit: "days",
                label: "",
              }
            : kind === "checkpoint"
              ? { id, kind: "checkpoint", label: "Checkpoint" }
              : { id, kind: "trigger", event: "", label: "" };
    setSteps((prev) => [...prev, next]);
  };

  const moveStep = (index: number, delta: -1 | 1) => {
    setSteps((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      if (item) copy.splice(target, 0, item);
      return copy;
    });
  };

  const saveMutation = useMutation({
    mutationFn: async (opts: { enableAfterSave: boolean }) => {
      const cleanedExitOn = exitEvents
        .map((row) => row.event.trim())
        .filter(Boolean)
        .map((event) => ({ event }));

      const suppress: BlueprintDurationInput = suppressEnabled
        ? toDurationInput(suppressValue, suppressUnit)
        : {};
      const entryPeriod: BlueprintDurationInput | undefined =
        entryLimit === "once_per_period"
          ? toDurationInput(entryPeriodValue, entryPeriodUnit)
          : undefined;

      if (mode === "create") {
        const body: CreateBlueprintBody = {
          name: name.trim(),
          ...(description.trim() ? { description: description.trim() } : {}),
          status: opts.enableAfterSave ? "enabled" : "draft",
          triggerEvent: triggerEvent.trim(),
          entryLimit,
          ...(entryPeriod ? { entryPeriod } : {}),
          ...(cleanedExitOn.length > 0 ? { exitOn: cleanedExitOn } : {}),
          suppress,
          graph: compiledGraph,
          source: "studio",
        };
        const res = await createBlueprint(body);
        return res.blueprint;
      }

      const id = existing?.id ?? "";
      const patch: UpdateBlueprintBody = {
        name: name.trim(),
        description: description.trim() || null,
        triggerEvent: triggerEvent.trim(),
        entryLimit,
        entryPeriod: entryPeriod ?? null,
        exitOn: cleanedExitOn.length > 0 ? cleanedExitOn : null,
        suppress,
        graph: compiledGraph,
      };
      const updated = await updateBlueprint(id, patch);
      if (opts.enableAfterSave && updated.blueprint.status !== "enabled") {
        const enabled = await enableBlueprint(id);
        return enabled.blueprint;
      }
      return updated.blueprint;
    },
    onSuccess: (bp, vars) => {
      setSubmitError(null);
      toast({
        title: vars.enableAfterSave
          ? "Blueprint saved and enabled"
          : mode === "create"
            ? "Blueprint draft created"
            : "Blueprint updated",
      });
      void queryClient.invalidateQueries({ queryKey: qk.blueprints });
      void queryClient.invalidateQueries({ queryKey: qk.blueprint(bp.id) });
      void queryClient.invalidateQueries({
        queryKey: qk.blueprintGraph(bp.id),
      });
      void navigate({
        to: "/journeys/blueprints/$blueprintId",
        params: { blueprintId: bp.id },
      });
    },
    onError: (error) => {
      const { message, issues } = extractApiErrorInfo(error);
      setSubmitError(message);
      if (issues && issues.length > 0) {
        setValidation({ status: "invalid", issues });
      }
      toast({
        variant: "error",
        title: "Could not save blueprint",
        description: message,
      });
    },
  });

  const handleSave = (enableAfterSave: boolean) => {
    setSubmitError(null);
    if (!name.trim()) {
      setSubmitError("Blueprint name is required.");
      return;
    }
    if (!effectiveSlug) {
      setSubmitError("Blueprint ID / slug is required.");
      return;
    }
    if (!triggerEvent.trim()) {
      setSubmitError("Trigger event is required.");
      return;
    }
    saveMutation.mutate({ enableAfterSave });
  };

  const isPromoted = !!existing?.promotedToJourneyId;
  const inFlightCount = existing
    ? existing.counts.active + existing.counts.waiting
    : 0;

  return (
    <div className="space-y-6">
      <BackLink blueprintId={existing?.id} />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl tracking-[-0.02em] text-white">
            {mode === "create"
              ? "New journey blueprint"
              : `Edit ${existing?.name ?? "blueprint"}`}
          </h1>
          <p className="text-sm text-white/55">
            Build a structured lifecycle journey step-by-step with live graph
            validation and preview.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={runValidate.isPending || !effectiveSlug}
            onClick={() => {
              runValidate.mutate(compiledGraph, {
                onSuccess: (report) => {
                  toast(
                    report.valid
                      ? { title: "Blueprint graph is valid" }
                      : {
                          variant: "error",
                          title: `${report.issues.length} validation issue${report.issues.length === 1 ? "" : "s"} found`,
                        },
                  );
                },
              });
            }}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Validate
          </Button>
          {!isPromoted ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saveMutation.isPending}
                onClick={() => handleSave(false)}
              >
                <Save className="h-3.5 w-3.5" />
                {mode === "create" ? "Save draft" : "Save changes"}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={saveMutation.isPending}
                onClick={() => handleSave(true)}
              >
                <Play className="h-3.5 w-3.5" />
                Save &amp; Enable
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {isPromoted ? (
        <div className="rounded-md border border-accent/30 bg-accent/5 px-4 py-3 text-sm text-white/75">
          This blueprint was promoted to code journey{" "}
          <code className="font-mono text-accent">
            {existing?.promotedToJourneyId}
          </code>{" "}
          and is frozen. View it in read-only mode.
        </div>
      ) : null}

      {!isPromoted && inFlightCount > 0 ? (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          This blueprint currently has {inFlightCount} active/waiting
          enrollment(s). Changing the step sequence will be rejected until
          in-flight runs drain (disable the blueprint first to let them finish).
        </div>
      ) : null}

      {hydrated.hasUnsupportedNodes ? (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          This blueprint contains branching or connector nodes authored outside
          the linear step editor. Saving will replace the graph with the linear
          steps below.
        </div>
      ) : null}

      {submitError ? (
        <div className="rounded-md border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {submitError}
        </div>
      ) : null}

      {/* Live validation banner */}
      {validation.status === "valid" ? (
        <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>
            Graph passed validation ({compiledGraph.nodes.length} nodes,{" "}
            {compiledGraph.edges.length} edges).
          </span>
        </div>
      ) : validation.status === "invalid" && validation.issues.length > 0 ? (
        <div className="space-y-1.5 rounded-md border border-red-500/40 bg-red-500/10 px-3.5 py-3 text-xs text-red-200">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
            <span>
              {validation.issues.length} validation issue
              {validation.issues.length === 1 ? "" : "s"}
            </span>
          </div>
          <ul className="list-disc space-y-1 pl-6 text-red-200/90">
            {validation.issues.map((issue) => (
              <li
                key={`${issue.code}-${issue.nodeId ?? ""}-${issue.path.join(".")}-${issue.message}`}
              >
                {issue.nodeId ? (
                  <code className="mr-1.5 rounded bg-black/30 px-1 py-0.5 font-mono text-[11px]">
                    {issue.nodeId}
                  </code>
                ) : null}
                {issue.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Two-pane layout: left structured form, right live flow preview */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          {/* Metadata */}
          <Card>
            <CardHeader>
              <CardTitle>Metadata &amp; Entry Policy</CardTitle>
              <CardDescription>
                Identity, re-entry rules, and per-contact suppression window.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="bp-name">Name</Label>
                  <Input
                    id="bp-name"
                    placeholder="e.g. Trial Onboarding"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    disabled={isPromoted}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bp-slug">ID / slug</Label>
                  <Input
                    id="bp-slug"
                    placeholder="trial-onboarding"
                    className="font-mono text-xs"
                    value={effectiveSlug}
                    disabled={mode === "edit" || isPromoted}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setSlug(slugifyId(e.target.value));
                    }}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bp-description">Description</Label>
                <Input
                  id="bp-description"
                  placeholder="Optional summary of this journey's goal"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={isPromoted}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="bp-entry-limit">Entry limit</Label>
                  <Select
                    id="bp-entry-limit"
                    value={entryLimit}
                    disabled={isPromoted}
                    onChange={(e) =>
                      setEntryLimit(
                        e.target.value as
                          | "once"
                          | "once_per_period"
                          | "unlimited",
                      )
                    }
                  >
                    <option value="once">Once per user</option>
                    <option value="once_per_period">Once per period</option>
                    <option value="unlimited">Unlimited</option>
                  </Select>
                </div>

                {entryLimit === "once_per_period" ? (
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="bp-entry-period-val">Period</Label>
                      <Input
                        id="bp-entry-period-val"
                        type="number"
                        min={1}
                        disabled={isPromoted}
                        value={entryPeriodValue}
                        onChange={(e) =>
                          setEntryPeriodValue(
                            Math.max(1, Number(e.target.value) || 1),
                          )
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="bp-entry-period-unit">Unit</Label>
                      <Select
                        id="bp-entry-period-unit"
                        value={entryPeriodUnit}
                        disabled={isPromoted}
                        onChange={(e) =>
                          setEntryPeriodUnit(e.target.value as DurationUnit)
                        }
                      >
                        <option value="minutes">Minutes</option>
                        <option value="hours">Hours</option>
                        <option value="days">Days</option>
                      </Select>
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="space-y-2 border-t border-hairline-faint pt-3">
                <div className="flex items-center justify-between">
                  <Label className="text-xs text-white/70">
                    Suppress duration (optional)
                  </Label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isPromoted}
                    onClick={() => setSuppressEnabled((v) => !v)}
                  >
                    {suppressEnabled
                      ? "Disable suppression"
                      : "Add suppression"}
                  </Button>
                </div>
                {suppressEnabled ? (
                  <div className="grid grid-cols-2 gap-3 sm:max-w-xs">
                    <Input
                      aria-label="Suppress duration value"
                      type="number"
                      min={1}
                      disabled={isPromoted}
                      value={suppressValue}
                      onChange={(e) =>
                        setSuppressValue(
                          Math.max(1, Number(e.target.value) || 1),
                        )
                      }
                    />
                    <Select
                      aria-label="Suppress duration unit"
                      value={suppressUnit}
                      disabled={isPromoted}
                      onChange={(e) =>
                        setSuppressUnit(e.target.value as DurationUnit)
                      }
                    >
                      <option value="minutes">Minutes</option>
                      <option value="hours">Hours</option>
                      <option value="days">Days</option>
                    </Select>
                  </div>
                ) : (
                  <p className="text-xs text-white/40">
                    No post-send suppression window configured.
                  </p>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Trigger & Exit Events */}
          <Card>
            <CardHeader>
              <CardTitle>Trigger &amp; Exit Conditions</CardTitle>
              <CardDescription>
                Which event enrolls a contact, and optional events that exit
                them early.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>Trigger event</Label>
                <EventPicker
                  ariaLabel="Trigger event"
                  value={triggerEvent}
                  events={events}
                  journeys={journeys}
                  placeholder="e.g. user.signed_up"
                  allowCustom
                  onChange={setTriggerEvent}
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs text-white/70">
                    Exit on event(s) (optional)
                  </Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isPromoted}
                    onClick={() =>
                      setExitEvents((prev) => [
                        ...prev,
                        { id: `exit_${exitSeqRef.current++}`, event: "" },
                      ])
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add exit event
                  </Button>
                </div>
                {exitEvents.length === 0 ? (
                  <p className="text-xs text-white/40">
                    No early exit events — contacts run through all steps.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {exitEvents.map((row, idx) => (
                      <div key={row.id} className="flex items-center gap-2">
                        <div className="flex-1">
                          <EventPicker
                            ariaLabel={`Exit event ${idx + 1}`}
                            value={row.event}
                            events={events}
                            journeys={journeys}
                            placeholder="e.g. subscription.created"
                            allowCustom
                            onChange={(next) =>
                              setExitEvents((prev) =>
                                prev.map((item) =>
                                  item.id === row.id
                                    ? { ...item, event: next }
                                    : item,
                                ),
                              )
                            }
                          />
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="Remove exit event"
                          disabled={isPromoted}
                          onClick={() =>
                            setExitEvents((prev) =>
                              prev.filter((item) => item.id !== row.id),
                            )
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Steps */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Steps ({steps.length})</CardTitle>
                  <CardDescription>
                    Executed sequentially after the trigger fires.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {steps.length === 0 ? (
                <p className="rounded-md border border-dashed border-white/15 p-4 text-center text-sm text-white/50">
                  No steps yet — add an email, delay, wait, checkpoint, or
                  trigger below.
                </p>
              ) : (
                <div className="space-y-3">
                  {steps.map((step, index) => (
                    <StepCard
                      key={step.id}
                      step={step}
                      index={index}
                      total={steps.length}
                      templates={templates}
                      events={events}
                      journeys={journeys}
                      issues={validation.issues.filter(
                        (i) => i.nodeId === step.id,
                      )}
                      onChange={(next) =>
                        setSteps((prev) =>
                          prev.map((s) => (s.id === step.id ? next : s)),
                        )
                      }
                      onMove={(delta) => moveStep(index, delta)}
                      onDelete={() =>
                        setSteps((prev) => prev.filter((s) => s.id !== step.id))
                      }
                    />
                  ))}
                </div>
              )}

              {!isPromoted ? (
                <div className="flex flex-wrap gap-2 border-t border-hairline-faint pt-3">
                  {(
                    ["send", "sleep", "wait", "checkpoint", "trigger"] as const
                  ).map((kind) => {
                    const meta = STEP_META[kind];
                    const Icon = meta.icon;
                    return (
                      <Button
                        key={kind}
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => addStep(kind)}
                      >
                        <Icon className="h-3.5 w-3.5" />+ {meta.label}
                      </Button>
                    );
                  })}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>

        {/* Right pane: Live JourneyFlow preview */}
        <div className="lg:col-span-5">
          <div className="lg:sticky lg:top-6">
            <Card>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <CardTitle>Live Flow Preview</CardTitle>
                    <CardDescription>
                      Updates automatically as you edit steps.
                    </CardDescription>
                  </div>
                  <Badge
                    variant={
                      validation.status === "valid"
                        ? "default"
                        : validation.status === "invalid"
                          ? "secondary"
                          : "outline"
                    }
                  >
                    {validation.status === "checking"
                      ? "Validating…"
                      : validation.status === "valid"
                        ? "Valid"
                        : validation.status === "invalid"
                          ? `${validation.issues.length} issue${validation.issues.length === 1 ? "" : "s"}`
                          : "Draft"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-hidden rounded-b-lg border-t border-hairline-faint bg-black/25">
                  <ReactFlowProvider>
                    <LiveBlueprintFlowCanvas
                      graph={compiledGraph}
                      issueNodeIds={issueNodeIds}
                    />
                  </ReactFlowProvider>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
