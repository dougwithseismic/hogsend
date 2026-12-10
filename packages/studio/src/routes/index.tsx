import {
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { AppShell } from "@/components/layout/app-shell";
import { config } from "@/lib/config";
import { AlertsView } from "@/views/alerts-view";
import { BlueprintDetailView } from "@/views/blueprint-detail-view";
import { BucketsView } from "@/views/buckets-view";
import { CampaignDetailView } from "@/views/campaign-detail-view";
import { CampaignsView } from "@/views/campaigns-view";
import { ContactsView } from "@/views/contacts-view";
import { DealsView } from "@/views/deals-view";
import { DeliverabilityView } from "@/views/deliverability-view";
import { EventsView } from "@/views/events-view";
import { FlagEditorView } from "@/views/flags/flag-editor-view";
import { FlagsView } from "@/views/flags-view";
import { GroupDetailView } from "@/views/group-detail-view";
import { GroupsView } from "@/views/groups-view";
import { ImpactView } from "@/views/impact-view";
import { IntegrationsView } from "@/views/integrations-view";
import { JourneyDetailView } from "@/views/journey-detail-view";
import { BlueprintEditorView } from "@/views/journeys/blueprint-editor-view";
import { JourneysView } from "@/views/journeys-view";
import { LinksView } from "@/views/links-view";
import { OverviewView } from "@/views/overview-view";
import { QrCodesView } from "@/views/qr-codes-view";
import { ReferralDetailView } from "@/views/referral-detail-view";
import { ReferralsView } from "@/views/referrals-view";
import { SendsView } from "@/views/sends-view";
import { SettingsView } from "@/views/settings-view";
import { SetupView } from "@/views/setup-view";
import { StreamsView } from "@/views/streams-view";
import { SuppressionsView } from "@/views/suppressions-view";
import { TemplatesView } from "@/views/templates-view";
import { WebhooksView } from "@/views/webhooks-view";

const rootRoute = createRootRoute({
  component: AppShell,
});

const overviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: OverviewView,
});

const streamsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/streams",
  component: StreamsView,
});

const impactRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/impact",
  component: ImpactView,
});

const eventsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/events",
  component: EventsView,
});

const sendsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sends",
  component: SendsView,
});

const deliverabilityRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/deliverability",
  component: DeliverabilityView,
});

const templatesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/templates",
  component: TemplatesView,
});

const linksRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/links",
  component: LinksView,
});

const dealsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/deals",
  component: DealsView,
});

const qrCodesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/qr-codes",
  component: QrCodesView,
});

const campaignsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/campaigns",
  component: CampaignsView,
});

const campaignDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/campaigns/$campaignId",
  // Same prop-threading pattern as the journey detail route below: read the
  // param here so the view stays router-agnostic.
  component: function CampaignDetailRoute() {
    const { campaignId } = campaignDetailRoute.useParams();
    return <CampaignDetailView campaignId={campaignId} />;
  },
});

const journeysRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/journeys",
  component: JourneysView,
});

const journeyDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/journeys/$journeyId",
  // Read the path param here and hand it down as a plain prop so the view stays
  // router-agnostic (and there's no view↔route circular import).
  component: function JourneyDetailRoute() {
    const { journeyId } = journeyDetailRoute.useParams();
    return <JourneyDetailView journeyId={journeyId} />;
  },
});

// `/journeys/blueprints/new` MUST be registered BEFORE
// `/journeys/blueprints/$blueprintId` so the literal path wins over the param.
const blueprintNewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/journeys/blueprints/new",
  component: function BlueprintNewRoute() {
    return <BlueprintEditorView mode="create" />;
  },
});

const blueprintDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/journeys/blueprints/$blueprintId",
  // Same prop-threading pattern as journeyDetailRoute above.
  component: function BlueprintDetailRoute() {
    const { blueprintId } = blueprintDetailRoute.useParams();
    return <BlueprintDetailView blueprintId={blueprintId} />;
  },
});

const blueprintEditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/journeys/blueprints/$blueprintId/edit",
  component: function BlueprintEditRoute() {
    const { blueprintId } = blueprintEditRoute.useParams();
    return <BlueprintEditorView mode="edit" blueprintId={blueprintId} />;
  },
});

const flagsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/flags",
  component: FlagsView,
});

// `/flags/new` must be registered BEFORE `/flags/$flagId` so the literal path
// wins over the param route (otherwise "new" would match as a flag id).
const flagNewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/flags/new",
  component: function FlagNewRoute() {
    return <FlagEditorView mode="create" />;
  },
});

const flagEditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/flags/$flagId",
  // Same prop-threading pattern as the campaign/journey detail routes: read the
  // param here so the view stays router-agnostic.
  component: function FlagEditRoute() {
    const { flagId } = flagEditRoute.useParams();
    return <FlagEditorView mode="edit" flagId={flagId} />;
  },
});

const bucketsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/buckets",
  component: BucketsView,
});

const groupsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/groups",
  component: GroupsView,
});

const groupDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/groups/$groupType/$groupKey",
  // Same prop-threading pattern as the campaign/journey detail routes: read the
  // params here so the view stays router-agnostic.
  component: function GroupDetailRoute() {
    const { groupType, groupKey } = groupDetailRoute.useParams();
    return <GroupDetailView groupType={groupType} groupKey={groupKey} />;
  },
});

const referralsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/referrals",
  component: ReferralsView,
});

const referralDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/referrals/$contactId",
  // Params are read here so the view stays router-agnostic, matching the
  // group/campaign detail routes.
  component: function ReferralDetailRoute() {
    const { contactId } = referralDetailRoute.useParams();
    return <ReferralDetailView contactId={contactId} />;
  },
});

const contactsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/contacts",
  // Deep link: /contacts?contact=<uuid> opens that contact's drawer — the
  // "open profile" target for pickers and anything else that links a person.
  validateSearch: (search: Record<string, unknown>): { contact?: string } => ({
    contact: typeof search.contact === "string" ? search.contact : undefined,
  }),
  // Search params are read here so the view stays router-agnostic.
  component: function ContactsRoute() {
    const { contact } = contactsRoute.useSearch();
    return <ContactsView initialContactId={contact ?? null} />;
  },
});

const suppressionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/suppressions",
  component: SuppressionsView,
});

const webhooksRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/webhooks",
  component: WebhooksView,
});

const alertsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/alerts",
  component: AlertsView,
});

const integrationsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/integrations",
  component: IntegrationsView,
});

const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/setup",
  component: SetupView,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings",
  component: SettingsView,
});

const routeTree = rootRoute.addChildren([
  overviewRoute,
  streamsRoute,
  impactRoute,
  eventsRoute,
  sendsRoute,
  deliverabilityRoute,
  templatesRoute,
  linksRoute,
  qrCodesRoute,
  dealsRoute,
  campaignsRoute,
  campaignDetailRoute,
  journeysRoute,
  journeyDetailRoute,
  blueprintNewRoute,
  blueprintDetailRoute,
  blueprintEditRoute,
  flagsRoute,
  flagNewRoute,
  flagEditRoute,
  bucketsRoute,
  groupsRoute,
  groupDetailRoute,
  referralsRoute,
  referralDetailRoute,
  contactsRoute,
  suppressionsRoute,
  webhooksRoute,
  alertsRoute,
  integrationsRoute,
  setupRoute,
  settingsRoute,
]);

export const router = createRouter({
  routeTree,
  // Studio is mounted under /studio (or /demo in static demo builds); matches vite `base`.
  basepath: config.basePath,
  defaultPreload: "intent",
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
