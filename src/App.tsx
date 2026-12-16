import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CalendarRange,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  FileSearch,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  Kanban,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Table2,
  Timer,
  UserCheck,
} from "lucide-react";
import {
  clearAzurePat,
  hasAzurePat,
  setAzurePat,
} from "./integrations/azure-devops/azure.auth";
import {
  AZURE_DEVOPS_CONFIG,
  DAILY_QUERY_IDS,
  DEFAULT_INCLUDED_REPOS,
} from "./integrations/azure-devops/azure.config";
import type {
  ProjectPullRequest,
  SavedQueryData,
  SprintIteration,
  WorkItem,
} from "./integrations/azure-devops/azure.types";
import {
  getCurrentAzureUser,
  getMyActivePullRequests,
} from "./integrations/azure-devops/services/pull-requests.service";
import {
  getCurrentSprint,
  getMyActiveWorkItems,
  getMyDailyTasks,
  getSprintWorkItems,
  runSavedQuery,
} from "./integrations/azure-devops/services/work-items.service";

type NavSection = "overall" | "prs" | "queries" | "work" | "sprint";
type RepoFilter =
  | "INCLUDED_3"
  | "ALL_REPOS"
  | (typeof DEFAULT_INCLUDED_REPOS)[number];

const NEW_OR_ACTIVE_STATES = new Set(["New", "Active"]);
const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-[#0078d4] focus-visible:outline-offset-1";

function stripRefsPrefix(refName: string): string {
  return refName.replace(/^refs\/heads\//, "");
}

function formatRelativeTime(isoDate: string): string {
  if (!isoDate) return "";
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const mins = Math.max(1, Math.floor(diffMs / 60_000));
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function formatShortDate(isoDate?: string): string {
  if (!isoDate) return "—";
  return new Date(isoDate).toLocaleDateString([], {
    month: "short",
    day: "numeric",
  });
}

function getDaysRemaining(finishDate?: string): number | null {
  if (!finishDate) return null;
  const diff = new Date(finishDate).getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / 86_400_000));
}

function buildPrWebUrl(pr: ProjectPullRequest): string {
  const org = AZURE_DEVOPS_CONFIG.organization;
  const project = encodeURIComponent(pr.projectName);
  const repo = encodeURIComponent(pr.repository?.name ?? pr.projectName);
  return `https://dev.azure.com/${org}/${project}/_git/${repo}/pullrequest/${pr.pullRequestId}`;
}

function buildWorkItemWebUrl(id: number): string {
  const org = AZURE_DEVOPS_CONFIG.organization;
  const project = encodeURIComponent(AZURE_DEVOPS_CONFIG.project);
  return `https://dev.azure.com/${org}/${project}/_workitems/edit/${id}`;
}

function buildQueryWebUrl(queryId: string): string {
  const org = AZURE_DEVOPS_CONFIG.organization;
  const project = encodeURIComponent(AZURE_DEVOPS_CONFIG.project);
  return `https://dev.azure.com/${org}/${project}/_queries/query/${queryId}/`;
}

function getFieldString(item: WorkItem, key: string, fallback = ""): string {
  const val = item.fields[key];
  if (typeof val === "string") return val;
  if (val && typeof val === "object" && "displayName" in val) {
    return String((val as { displayName: unknown }).displayName ?? fallback);
  }
  return fallback;
}

function getAssignedUserId(item: WorkItem): string | null {
  const val = item.fields["System.AssignedTo"];
  if (val && typeof val === "object" && "id" in val) {
    return String((val as { id: unknown }).id ?? "");
  }
  return null;
}

function isNewOrActive(item: WorkItem): boolean {
  return NEW_OR_ACTIVE_STATES.has(getFieldString(item, "System.State"));
}

function getLeftStripColor(type: string): string {
  switch (type) {
    case "User Story":
      return "border-l-[#0078D4]";
    case "Bug":
      return "border-l-[#D13438]";
    case "Feature":
      return "border-l-[#107C10]";
    case "Task":
      return "border-l-[#F2C811]";
    default:
      return "border-l-[#8A8886]";
  }
}

function getTypePillClass(type: string): string {
  switch (type) {
    case "User Story":
      return "bg-[#EFF6FC] text-[#005A9E] border-[#C7E0F4]";
    case "Bug":
      return "bg-[#FDE7E9] text-[#A4262C] border-[#F1BBBC]";
    case "Feature":
      return "bg-[#DFF6DD] text-[#107C10] border-[#BAE8B7]";
    case "Task":
      return "bg-[#FFF4CE] text-[#795E00] border-[#F2E0A6]";
    default:
      return "bg-[#F4F4F4] text-[#605E5C] border-[#E1DFDD]";
  }
}

function getStatePillClass(state: string): string {
  switch (state) {
    case "New":
      return "bg-[#EFF6FC] text-[#005A9E] border-[#C7E0F4]";
    case "Active":
    case "Development":
      return "bg-[#FFF4CE] text-[#8A5000] border-[#F5DFA0]";
    case "Closed":
    case "Done":
    case "Resolved":
      return "bg-[#DFF6DD] text-[#107C10] border-[#BAE8B7]";
    default:
      return "bg-[#F4F4F4] text-[#605E5C] border-[#E1DFDD]";
  }
}

const SECTION_LABELS: Record<NavSection, string> = {
  overall: "Overview",
  prs: "Pull Requests",
  queries: "Daily Queries",
  work: "My Work & Tasks",
  sprint: "Sprint Board",
};

export default function App() {
  const [now, setNow] = useState(new Date());
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeSection, setActiveSection] = useState<NavSection>("overall");

  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [currentUserName, setCurrentUserName] = useState<string | null>(null);

  const [createdPrs, setCreatedPrs] = useState<ProjectPullRequest[]>([]);
  const [reviewPrs, setReviewPrs] = useState<ProjectPullRequest[]>([]);
  const [dailyTasks, setDailyTasks] = useState<WorkItem[]>([]);
  const [workItems, setWorkItems] = useState<WorkItem[]>([]);
  const [hypercareQuery, setHypercareQuery] = useState<SavedQueryData | null>(
    null,
  );
  const [integrationQuery, setIntegrationQuery] =
    useState<SavedQueryData | null>(null);
  const [currentSprint, setCurrentSprint] = useState<SprintIteration | null>(
    null,
  );
  const [sprintItems, setSprintItems] = useState<WorkItem[]>([]);

  // Interactive filters
  const [repoFilter, setRepoFilter] = useState<RepoFilter>("INCLUDED_3");
  const [overallPrTab, setOverallPrTab] = useState<"created" | "review">(
    "created",
  );
  const [overallQueryTab, setOverallQueryTab] = useState<
    "hypercare" | "integration"
  >("hypercare");
  const [queryStateFilter, setQueryStateFilter] = useState<
    "new_active" | "all"
  >("new_active");
  const [workItemTypeFilter, setWorkItemTypeFilter] = useState<string>("ALL");
  const [sprintViewMode, setSprintViewMode] = useState<"board" | "table">(
    "board",
  );
  const [sprintOnlyMine, setSprintOnlyMine] = useState(false);
  const [sprintStateFilter, setSprintStateFilter] = useState<string>("ALL");
  const [searchText, setSearchText] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const [patConfigured, setPatConfigured] = useState(() => hasAzurePat());
  const [showPatModal, setShowPatModal] = useState(() => !hasAzurePat());
  const [patInput, setPatInput] = useState("");

  const loadAzureData = useCallback(async () => {
    if (!hasAzurePat()) {
      setPatConfigured(false);
      setShowPatModal(true);
      setLoading(false);
      return;
    }

    setPatConfigured(true);
    setLoading(true);
    setError(null);

    try {
      const user = await getCurrentAzureUser();
      setCurrentUserId(user.id);
      setCurrentUserName(user.providerDisplayName);

      const [
        prsRes,
        tasksRes,
        itemsRes,
        hypercareRes,
        integrationRes,
        sprintRes,
      ] = await Promise.allSettled([
        getMyActivePullRequests(user.id),
        getMyDailyTasks(50),
        getMyActiveWorkItems(50),
        runSavedQuery(DAILY_QUERY_IDS.hypercareBugs),
        runSavedQuery(DAILY_QUERY_IDS.integrationBugs),
        getCurrentSprint(AZURE_DEVOPS_CONFIG.team),
      ]);

      const errors: string[] = [];

      if (prsRes.status === "fulfilled") {
        setCreatedPrs(prsRes.value.createdByMe);
        setReviewPrs(prsRes.value.needsMyReview);
      } else {
        errors.push(`PRs: ${prsRes.reason?.message ?? "failed"}`);
      }

      if (tasksRes.status === "fulfilled") {
        setDailyTasks(tasksRes.value);
      } else {
        errors.push(`Daily tasks: ${tasksRes.reason?.message ?? "failed"}`);
      }

      if (itemsRes.status === "fulfilled") {
        setWorkItems(itemsRes.value);
      } else {
        errors.push(`Work items: ${itemsRes.reason?.message ?? "failed"}`);
      }

      if (hypercareRes.status === "fulfilled") {
        setHypercareQuery(hypercareRes.value);
      } else {
        errors.push(
          `Hypercare query: ${hypercareRes.reason?.message ?? "failed"}`,
        );
      }

      if (integrationRes.status === "fulfilled") {
        setIntegrationQuery(integrationRes.value);
      } else {
        errors.push(
          `Integration query: ${integrationRes.reason?.message ?? "failed"}`,
        );
      }

      if (sprintRes.status === "fulfilled") {
        setCurrentSprint(sprintRes.value);
        if (sprintRes.value) {
          try {
            const sItems = await getSprintWorkItems(
              sprintRes.value.id,
              AZURE_DEVOPS_CONFIG.team,
            );
            setSprintItems(sItems);
          } catch (err) {
            errors.push(
              `Sprint items: ${err instanceof Error ? err.message : "failed"}`,
            );
          }
        }
      } else {
        errors.push(`Sprint: ${sprintRes.reason?.message ?? "failed"}`);
      }

      if (errors.length > 0) {
        setError(errors.join(" | "));
      }

      setLastSynced(new Date());
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to connect to Azure DevOps",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAzureData();
    const interval = window.setInterval(() => void loadAzureData(), 120_000);
    return () => window.clearInterval(interval);
  }, [loadAzureData]);

  useEffect(() => {
    const clock = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(clock);
  }, []);

  const handleSavePat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!patInput.trim()) return;
    setAzurePat(patInput);
    setPatInput("");
    setPatConfigured(true);
    setShowPatModal(false);
    void loadAzureData();
  };

  const handleDisconnectPat = () => {
    clearAzurePat();
    setPatConfigured(false);
    setShowPatModal(true);
    setCreatedPrs([]);
    setReviewPrs([]);
    setDailyTasks([]);
    setWorkItems([]);
    setHypercareQuery(null);
    setIntegrationQuery(null);
    setCurrentSprint(null);
    setSprintItems([]);
    setCurrentUserId(null);
    setCurrentUserName(null);
    setLastSynced(null);
    setError(null);
  };

  const navigateTo = (section: NavSection) => {
    setActiveSection(section);
    setSearchText("");
  };

  const filterPrsByRepo = useCallback(
    (prs: ProjectPullRequest[]) => {
      const q = searchText.trim().toLowerCase();
      return prs.filter((pr) => {
        const repoOk =
          repoFilter === "ALL_REPOS"
            ? true
            : repoFilter === "INCLUDED_3"
              ? DEFAULT_INCLUDED_REPOS.includes(
                  (pr.repository?.name ??
                    "") as (typeof DEFAULT_INCLUDED_REPOS)[number],
                )
              : pr.repository?.name === repoFilter;
        if (!repoOk) return false;
        if (!q) return true;
        return (
          pr.title.toLowerCase().includes(q) ||
          String(pr.pullRequestId).includes(q) ||
          (pr.repository?.name ?? "").toLowerCase().includes(q)
        );
      });
    },
    [repoFilter, searchText],
  );

  const visibleCreatedPrs = useMemo(
    () => filterPrsByRepo(createdPrs),
    [createdPrs, filterPrsByRepo],
  );
  const visibleReviewPrs = useMemo(
    () => filterPrsByRepo(reviewPrs),
    [reviewPrs, filterPrsByRepo],
  );

  const hypercareFiltered = useMemo(() => {
    const items = hypercareQuery?.items ?? [];
    const byState =
      queryStateFilter === "new_active" ? items.filter(isNewOrActive) : items;
    const q = searchText.trim().toLowerCase();
    return q
      ? byState.filter(
          (i) =>
            getFieldString(i, "System.Title").toLowerCase().includes(q) ||
            String(i.id).includes(q),
        )
      : byState;
  }, [hypercareQuery, queryStateFilter, searchText]);

  const integrationFiltered = useMemo(() => {
    const items = integrationQuery?.items ?? [];
    const byState =
      queryStateFilter === "new_active" ? items.filter(isNewOrActive) : items;
    const q = searchText.trim().toLowerCase();
    return q
      ? byState.filter(
          (i) =>
            getFieldString(i, "System.Title").toLowerCase().includes(q) ||
            String(i.id).includes(q),
        )
      : byState;
  }, [integrationQuery, queryStateFilter, searchText]);

  const hypercareNewActiveCount = useMemo(
    () => (hypercareQuery?.items ?? []).filter(isNewOrActive).length,
    [hypercareQuery],
  );
  const integrationNewActiveCount = useMemo(
    () => (integrationQuery?.items ?? []).filter(isNewOrActive).length,
    [integrationQuery],
  );

  const sprintStats = useMemo(() => {
    let newCount = 0;
    let activeCount = 0;
    let doneCount = 0;
    let myCount = 0;
    for (const item of sprintItems) {
      const state = getFieldString(item, "System.State");
      if (state === "New") newCount += 1;
      else if (state === "Closed" || state === "Done" || state === "Resolved")
        doneCount += 1;
      else activeCount += 1;
      if (currentUserId && getAssignedUserId(item) === currentUserId) {
        myCount += 1;
      }
    }
    const total = sprintItems.length;
    const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0;
    return { total, newCount, activeCount, doneCount, myCount, pct };
  }, [sprintItems, currentUserId]);

  const visibleSprintItems = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return sprintItems.filter((item) => {
      if (
        sprintOnlyMine &&
        currentUserId &&
        getAssignedUserId(item) !== currentUserId
      ) {
        return false;
      }
      const state = getFieldString(item, "System.State");
      if (sprintStateFilter === "NEW_ACTIVE" && !isNewOrActive(item)) {
        return false;
      }
      if (
        sprintStateFilter !== "ALL" &&
        sprintStateFilter !== "NEW_ACTIVE" &&
        state !== sprintStateFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        getFieldString(item, "System.Title").toLowerCase().includes(q) ||
        String(item.id).includes(q)
      );
    });
  }, [
    sprintItems,
    sprintOnlyMine,
    currentUserId,
    sprintStateFilter,
    searchText,
  ]);

  const sprintColumns = useMemo(() => {
    const colNew: WorkItem[] = [];
    const colActive: WorkItem[] = [];
    const colDone: WorkItem[] = [];
    for (const item of visibleSprintItems) {
      const state = getFieldString(item, "System.State");
      if (state === "New") colNew.push(item);
      else if (state === "Closed" || state === "Done" || state === "Resolved") {
        colDone.push(item);
      } else {
        colActive.push(item);
      }
    }
    return { colNew, colActive, colDone };
  }, [visibleSprintItems]);

  const workItemTypes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of workItems) {
      const type = getFieldString(item, "System.WorkItemType", "Other");
      counts.set(type, (counts.get(type) ?? 0) + 1);
    }
    return Array.from(counts.entries());
  }, [workItems]);

  const visibleWorkItems = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return workItems.filter((item) => {
      if (
        workItemTypeFilter !== "ALL" &&
        getFieldString(item, "System.WorkItemType") !== workItemTypeFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        getFieldString(item, "System.Title").toLowerCase().includes(q) ||
        String(item.id).includes(q)
      );
    });
  }, [workItems, workItemTypeFilter, searchText]);

  const daysLeft = getDaysRemaining(currentSprint?.attributes.finishDate);
  const time = now.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });

  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      id: "overall",
      label: "Overview",
      icon: <LayoutDashboard className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: "prs",
      label: "Pull Requests",
      icon: <GitPullRequest className="w-4 h-4 shrink-0" aria-hidden="true" />,
      badge: visibleCreatedPrs.length + visibleReviewPrs.length,
    },
    {
      id: "queries",
      label: "Daily Queries",
      icon: <FileSearch className="w-4 h-4 shrink-0" aria-hidden="true" />,
      badge: hypercareNewActiveCount + integrationNewActiveCount,
    },
    {
      id: "work",
      label: "My Work & Tasks",
      icon: <ListChecks className="w-4 h-4 shrink-0" aria-hidden="true" />,
      badge: dailyTasks.length + workItems.length,
    },
    {
      id: "sprint",
      label: `Sprint ${AZURE_DEVOPS_CONFIG.team}`,
      icon: <CalendarRange className="w-4 h-4 shrink-0" aria-hidden="true" />,
      badge: sprintStats.total,
    },
  ];

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#FFFFFF] text-[#252423] flex flex-col">
      {/* Slim Top Breadcrumb / Header Bar */}
      <header className="h-11 shrink-0 bg-[#F8F8F8] border-b border-[#E1DFDD] px-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={() => setSidebarCollapsed((v) => !v)}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={`p-1.5 rounded-[2px] text-[#605E5C] hover:bg-[#EAEAEA] hover:text-[#252423] ${FOCUS_RING}`}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          <div className="h-6 w-6 rounded-[2px] bg-[#0078D4] flex items-center justify-center shrink-0">
            <GitPullRequest
              className="w-3.5 h-3.5 text-white"
              aria-hidden="true"
            />
          </div>

          {/* Breadcrumb */}
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-1 text-xs min-w-0"
          >
            <span className="font-semibold text-[#252423] truncate">
              {AZURE_DEVOPS_CONFIG.organization}
            </span>
            <ChevronRight
              className="w-3.5 h-3.5 text-[#605E5C] shrink-0"
              aria-hidden="true"
            />
            <span className="text-[#605E5C] truncate">
              {AZURE_DEVOPS_CONFIG.project} / {AZURE_DEVOPS_CONFIG.team}
            </span>
            <ChevronRight
              className="w-3.5 h-3.5 text-[#605E5C] shrink-0"
              aria-hidden="true"
            />
            <span className="font-semibold text-[#0078D4] truncate">
              {SECTION_LABELS[activeSection]}
            </span>
          </nav>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {activeSection !== "overall" && (
            <div className="relative w-60">
              <Search
                className="w-3.5 h-3.5 text-[#605E5C] absolute left-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Filter items by title, ID, or repository"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Filter title, ID, or repo..."
                className={`w-full bg-[#FFFFFF] border border-[#E1DFDD] rounded-[2px] pl-7 pr-2.5 py-1 text-xs text-[#252423] placeholder:text-[#605E5C] focus:border-[#0078D4] focus:outline-none ${FOCUS_RING}`}
              />
            </div>
          )}

          {currentUserName && (
            <span className="hidden md:inline-flex items-center gap-1 text-xs text-[#605E5C] px-2 py-0.5 bg-[#FFFFFF] border border-[#EAEAEA] rounded-[2px]">
              <UserCheck
                className="w-3.5 h-3.5 text-[#107C10]"
                aria-hidden="true"
              />
              {currentUserName}
            </span>
          )}

          <button
            onClick={() => setShowPatModal(true)}
            title="Configure Azure DevOps PAT (stored in localStorage)"
            className={`flex items-center gap-1 text-xs px-2 py-1 rounded-[2px] border font-medium ${FOCUS_RING} ${
              patConfigured
                ? "bg-[#FFFFFF] hover:bg-[#F4F4F4] border-[#E1DFDD] text-[#252423]"
                : "bg-[#FFF4CE] border-[#F5DFA0] text-[#8A5000]"
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 text-[#0078D4]" aria-hidden="true" />
            <span className="hidden sm:inline">PAT</span>
          </button>

          <button
            onClick={() => void loadAzureData()}
            disabled={loading}
            aria-label="Sync Azure DevOps data"
            className={`flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-[2px] bg-[#0078D4] hover:bg-[#106EBE] text-white font-medium disabled:opacity-50 ${FOCUS_RING}`}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>
              {lastSynced
                ? lastSynced.toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : "Sync"}
            </span>
          </button>

          <span className="text-xs font-medium text-[#605E5C] tabular-nums">
            {time}
          </span>
        </div>
      </header>

      {/* Body: Collapsible Left Vertical Sidebar + Main Content */}
      <div className="flex-1 min-h-0 flex">
        <aside
          aria-label="Primary navigation"
          className={`shrink-0 bg-[#F4F4F4] border-r border-[#E1DFDD] flex flex-col justify-between py-2 transition-all ${
            sidebarCollapsed ? "w-12" : "w-52"
          }`}
        >
          <nav className="space-y-0.5 px-1.5">
            {navItems.map((item) => {
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => navigateTo(item.id)}
                  title={sidebarCollapsed ? item.label : undefined}
                  aria-current={isActive ? "page" : undefined}
                  className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-[2px] text-xs transition-colors ${FOCUS_RING} ${
                    isActive
                      ? "bg-[#FFFFFF] text-[#0078D4] font-semibold border border-[#E1DFDD] border-l-2 border-l-[#0078D4]"
                      : "text-[#252423] hover:bg-[#EAEAEA]"
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {item.icon}
                    {!sidebarCollapsed && (
                      <span className="truncate">{item.label}</span>
                    )}
                  </span>
                  {!sidebarCollapsed && item.badge !== undefined && (
                    <span className="text-[11px] px-1.5 py-0.2 rounded-full bg-[#EAEAEA] text-[#605E5C] font-medium tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {!sidebarCollapsed && (
            <div className="px-2.5 pt-2 border-t border-[#E1DFDD] text-[11px] text-[#605E5C]">
              <div className="font-medium text-[#252423] truncate">
                {currentSprint?.name ?? "Sprint"}
              </div>
              <div className="mt-0.5">
                {daysLeft !== null ? `${daysLeft}d left` : "Current"} ·{" "}
                {sprintStats.pct}% done
              </div>
            </div>
          )}
        </aside>

        {/* Main Workspace Canvas */}
        <main className="flex-1 min-w-0 min-h-0 bg-[#FFFFFF] p-3 flex flex-col gap-2.5 overflow-hidden">
          {error && (
            <div
              role="alert"
              aria-live="polite"
              className="px-2.5 py-1.5 rounded-[2px] bg-[#FDE7E9] border border-[#D13438] text-[#A4262C] text-xs flex items-center gap-2 shrink-0"
            >
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{error}</span>
            </div>
          )}

          {activeSection === "overall" && (
            <>
              {/* Compact Sprint Strip + KPI Metrics */}
              <div className="grid grid-cols-6 gap-2 shrink-0">
                <div className="col-span-2 bg-[#F8F8F8] border border-[#E1DFDD] rounded-[2px] px-3 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-[#252423] truncate">
                        {currentSprint?.name ?? "Loading Sprint..."}
                      </span>
                      {daysLeft !== null && (
                        <span className="inline-flex items-center gap-0.5 text-[11px] px-1.5 py-0.2 rounded-full bg-[#FFF4CE] text-[#8A5000] border border-[#F5DFA0] shrink-0">
                          <Timer className="w-3 h-3" aria-hidden="true" />
                          {daysLeft}d
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#605E5C] mt-0.5">
                      {formatShortDate(currentSprint?.attributes.startDate)} –{" "}
                      {formatShortDate(currentSprint?.attributes.finishDate)} ·{" "}
                      {sprintStats.doneCount}/{sprintStats.total} done
                    </div>
                  </div>
                  <button
                    onClick={() => navigateTo("sprint")}
                    className={`text-xs px-2 py-1 rounded-[2px] bg-[#FFFFFF] hover:bg-[#F4F4F4] border border-[#E1DFDD] text-[#0078D4] font-medium shrink-0 ${FOCUS_RING}`}
                  >
                    Board
                  </button>
                </div>

                <KpiCell
                  label="Raised by Me"
                  value={visibleCreatedPrs.length}
                  sub="Active PRs"
                  accent="text-[#0078D4]"
                  onClick={() => navigateTo("prs")}
                />
                <KpiCell
                  label="Needs My Review"
                  value={visibleReviewPrs.length}
                  sub="Assigned PRs"
                  accent="text-[#CA5010]"
                  onClick={() => navigateTo("prs")}
                />
                <KpiCell
                  label="My Daily Tasks"
                  value={dailyTasks.length}
                  sub={`${workItems.length} stories/bugs`}
                  accent="text-[#107C10]"
                  onClick={() => navigateTo("work")}
                />
                <KpiCell
                  label="Daily Queries"
                  value={hypercareNewActiveCount + integrationNewActiveCount}
                  sub="New & Active"
                  accent="text-[#A4262C]"
                  onClick={() => navigateTo("queries")}
                />
              </div>

              {/* 4-Panel High-Density Overview Grid */}
              <div className="grid grid-cols-12 gap-2.5 flex-1 min-h-0">
                {/* Panel 1: Pull Requests */}
                <section className="col-span-6 bg-[#FFFFFF] border border-[#E1DFDD] rounded-[2px] flex flex-col min-h-0">
                  <div className="px-3 py-1.5 bg-[#F8F8F8] border-b border-[#EAEAEA] flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-xs font-semibold text-[#252423]">
                        Pull Requests
                      </h2>
                      <div className="flex border border-[#E1DFDD] rounded-[2px] bg-[#FFFFFF] overflow-hidden">
                        <button
                          onClick={() => setOverallPrTab("created")}
                          className={`text-[11px] px-2 py-0.5 font-medium ${FOCUS_RING} ${
                            overallPrTab === "created"
                              ? "bg-[#0078D4] text-white"
                              : "text-[#605E5C] hover:bg-[#F4F4F4]"
                          }`}
                        >
                          Raised ({visibleCreatedPrs.length})
                        </button>
                        <button
                          onClick={() => setOverallPrTab("review")}
                          className={`text-[11px] px-2 py-0.5 font-medium ${FOCUS_RING} ${
                            overallPrTab === "review"
                              ? "bg-[#0078D4] text-white"
                              : "text-[#605E5C] hover:bg-[#F4F4F4]"
                          }`}
                        >
                          Review ({visibleReviewPrs.length})
                        </button>
                      </div>
                    </div>
                    <button
                      onClick={() => navigateTo("prs")}
                      className={`text-[11px] text-[#0078D4] hover:underline flex items-center gap-1 font-medium ${FOCUS_RING}`}
                    >
                      Open <ArrowRight className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex-1 min-h-0 overflow-auto">
                    <PrTable
                      prs={(overallPrTab === "created"
                        ? visibleCreatedPrs
                        : visibleReviewPrs
                      ).slice(0, 15)}
                      currentUserId={currentUserId}
                      mode={overallPrTab}
                    />
                  </div>
                </section>

                {/* Panel 2: Daily Queries (New & Active) */}
                <section className="col-span-6 bg-[#FFFFFF] border border-[#E1DFDD] rounded-[2px] flex flex-col min-h-0">
                  <div className="px-3 py-1.5 bg-[#F8F8F8] border-b border-[#EAEAEA] flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-xs font-semibold text-[#252423]">
                        Daily Queries (New &amp; Active)
                      </h2>
                      <div className="flex border border-[#E1DFDD] rounded-[2px] bg-[#FFFFFF] overflow-hidden">
                        <button
                          onClick={() => setOverallQueryTab("hypercare")}
                          className={`text-[11px] px-2 py-0.5 font-medium ${FOCUS_RING} ${
                            overallQueryTab === "hypercare"
                              ? "bg-[#0078D4] text-white"
                              : "text-[#605E5C] hover:bg-[#F4F4F4]"
                          }`}
                        >
                          Hypercare ({hypercareNewActiveCount})
                        </button>
                        <button
                          onClick={() => setOverallQueryTab("integration")}
                          className={`text-[11px] px-2 py-0.5 font-medium ${FOCUS_RING} ${
                            overallQueryTab === "integration"
                              ? "bg-[#0078D4] text-white"
                              : "text-[#605E5C] hover:bg-[#F4F4F4]"
                          }`}
                        >
                          I1 &amp; I2 ({integrationNewActiveCount})
                        </button>
                      </div>
                    </div>
                    <button
                      onClick={() => navigateTo("queries")}
                      className={`text-[11px] text-[#0078D4] hover:underline flex items-center gap-1 font-medium ${FOCUS_RING}`}
                    >
                      Open <ArrowRight className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex-1 min-h-0 overflow-auto">
                    <WorkItemTable
                      items={(overallQueryTab === "hypercare"
                        ? hypercareQuery?.items ?? []
                        : integrationQuery?.items ?? []
                      ).filter(isNewOrActive)}
                      showAssignee
                    />
                  </div>
                </section>

                {/* Panel 3: My Daily Tasks & Assigned Work Items (Kanban Cards) */}
                <section className="col-span-6 bg-[#FFFFFF] border border-[#E1DFDD] rounded-[2px] flex flex-col min-h-0">
                  <div className="px-3 py-1.5 bg-[#F8F8F8] border-b border-[#EAEAEA] flex items-center justify-between gap-2 shrink-0">
                    <h2 className="text-xs font-semibold text-[#252423]">
                      My Daily Tasks ({dailyTasks.length}) &amp; Assigned Work (
                      {workItems.length})
                    </h2>
                    <button
                      onClick={() => navigateTo("work")}
                      className={`text-[11px] text-[#0078D4] hover:underline flex items-center gap-1 font-medium ${FOCUS_RING}`}
                    >
                      Open <ArrowRight className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex-1 min-h-0 overflow-auto p-2 grid grid-cols-2 gap-1.5 content-start bg-[#F8F8F8]/50">
                    {[...dailyTasks, ...workItems].map((item) => (
                      <KanbanCard key={`ov-w-${item.id}`} item={item} />
                    ))}
                    {dailyTasks.length + workItems.length === 0 && (
                      <div className="col-span-2 py-8 text-center text-xs text-[#605E5C]">
                        No active tasks or work items assigned to you.
                      </div>
                    )}
                  </div>
                </section>

                {/* Panel 4: Sprint I2 Quick Kanban Snapshot */}
                <section className="col-span-6 bg-[#FFFFFF] border border-[#E1DFDD] rounded-[2px] flex flex-col min-h-0">
                  <div className="px-3 py-1.5 bg-[#F8F8F8] border-b border-[#EAEAEA] flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-xs font-semibold text-[#252423]">
                        Sprint {AZURE_DEVOPS_CONFIG.team} · Assigned to Me (
                        {sprintStats.myCount})
                      </h2>
                      <span className="text-[11px] px-1.5 py-0.2 rounded-full bg-[#EFF6FC] text-[#005A9E] border border-[#C7E0F4]">
                        New {sprintStats.newCount}
                      </span>
                      <span className="text-[11px] px-1.5 py-0.2 rounded-full bg-[#FFF4CE] text-[#8A5000] border border-[#F5DFA0]">
                        Active {sprintStats.activeCount}
                      </span>
                      <span className="text-[11px] px-1.5 py-0.2 rounded-full bg-[#DFF6DD] text-[#107C10] border border-[#BAE8B7]">
                        Done {sprintStats.doneCount}
                      </span>
                    </div>
                    <button
                      onClick={() => navigateTo("sprint")}
                      className={`text-[11px] text-[#0078D4] hover:underline flex items-center gap-1 font-medium ${FOCUS_RING}`}
                    >
                      Board <ArrowRight className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex-1 min-h-0 overflow-auto p-2 grid grid-cols-2 gap-1.5 content-start bg-[#F8F8F8]/50">
                    {sprintItems
                      .filter(
                        (item) =>
                          currentUserId &&
                          getAssignedUserId(item) === currentUserId,
                      )
                      .map((item) => (
                        <KanbanCard key={`ov-s-${item.id}`} item={item} />
                      ))}
                    {sprintStats.myCount === 0 && (
                      <div className="col-span-2 py-8 text-center text-xs text-[#605E5C]">
                        No items in current sprint assigned to you.
                      </div>
                    )}
                  </div>
                </section>
              </div>
            </>
          )}

          {activeSection === "prs" && (
            <div className="flex-1 min-h-0 flex flex-col gap-2">
              <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                <span className="text-xs font-medium text-[#605E5C] mr-1">
                  Repositories:
                </span>
                <FilterChip
                  active={repoFilter === "INCLUDED_3"}
                  onClick={() => setRepoFilter("INCLUDED_3")}
                  label="Included (3)"
                />
                {DEFAULT_INCLUDED_REPOS.map((repo) => (
                  <FilterChip
                    key={repo}
                    active={repoFilter === repo}
                    onClick={() => setRepoFilter(repo)}
                    label={repo}
                    icon={
                      <FolderGit2 className="w-3 h-3" aria-hidden="true" />
                    }
                  />
                ))}
                <FilterChip
                  active={repoFilter === "ALL_REPOS"}
                  onClick={() => setRepoFilter("ALL_REPOS")}
                  label="All Repos"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 flex-1 min-h-0">
                <div className="bg-[#FFFFFF] border border-[#E1DFDD] rounded-[2px] flex flex-col min-h-0">
                  <div className="px-3 py-2 bg-[#F8F8F8] border-b border-[#EAEAEA] text-xs font-semibold text-[#252423] shrink-0">
                    Raised by Me ({visibleCreatedPrs.length})
                  </div>
                  <div className="flex-1 min-h-0 overflow-auto">
                    <PrTable
                      prs={visibleCreatedPrs}
                      currentUserId={currentUserId}
                      mode="created"
                    />
                  </div>
                </div>

                <div className="bg-[#FFFFFF] border border-[#E1DFDD] rounded-[2px] flex flex-col min-h-0">
                  <div className="px-3 py-2 bg-[#F8F8F8] border-b border-[#EAEAEA] text-xs font-semibold text-[#252423] shrink-0">
                    Needs My Review ({visibleReviewPrs.length})
                  </div>
                  <div className="flex-1 min-h-0 overflow-auto">
                    <PrTable
                      prs={visibleReviewPrs}
                      currentUserId={currentUserId}
                      mode="review"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeSection === "queries" && (
            <div className="flex-1 min-h-0 flex flex-col gap-2">
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-xs font-medium text-[#605E5C] mr-1">
                  State:
                </span>
                <FilterChip
                  active={queryStateFilter === "new_active"}
                  onClick={() => setQueryStateFilter("new_active")}
                  label="New & Active Only"
                />
                <FilterChip
                  active={queryStateFilter === "all"}
                  onClick={() => setQueryStateFilter("all")}
                  label="All Query States"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 flex-1 min-h-0">
                <div className="bg-[#FFFFFF] border border-[#E1DFDD] rounded-[2px] flex flex-col min-h-0">
                  <div className="px-3 py-2 bg-[#F8F8F8] border-b border-[#EAEAEA] flex items-center justify-between gap-2 shrink-0">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#252423] truncate">
                        {hypercareQuery?.name ??
                          "All Hypercare Open Bugs_Integration"}
                      </div>
                      <div className="text-[11px] text-[#605E5C]">
                        Showing {hypercareFiltered.length} of{" "}
                        {hypercareQuery?.items.length ?? 0}
                      </div>
                    </div>
                    <a
                      href={buildQueryWebUrl(DAILY_QUERY_IDS.hypercareBugs)}
                      target="_blank"
                      rel="noreferrer"
                      className={`text-xs text-[#0078D4] hover:underline flex items-center gap-1 shrink-0 ${FOCUS_RING}`}
                    >
                      Azure <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </div>
                  <div className="flex-1 min-h-0 overflow-auto">
                    <WorkItemTable items={hypercareFiltered} showAssignee />
                  </div>
                </div>

                <div className="bg-[#FFFFFF] border border-[#E1DFDD] rounded-[2px] flex flex-col min-h-0">
                  <div className="px-3 py-2 bg-[#F8F8F8] border-b border-[#EAEAEA] flex items-center justify-between gap-2 shrink-0">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#252423] truncate">
                        {integrationQuery?.name ??
                          "All Integration Bugs (I1 and I2)"}
                      </div>
                      <div className="text-[11px] text-[#605E5C]">
                        Showing {integrationFiltered.length} of{" "}
                        {integrationQuery?.items.length ?? 0}
                      </div>
                    </div>
                    <a
                      href={buildQueryWebUrl(DAILY_QUERY_IDS.integrationBugs)}
                      target="_blank"
                      rel="noreferrer"
                      className={`text-xs text-[#0078D4] hover:underline flex items-center gap-1 shrink-0 ${FOCUS_RING}`}
                    >
                      Azure <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </div>
                  <div className="flex-1 min-h-0 overflow-auto">
                    <WorkItemTable items={integrationFiltered} showAssignee />
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeSection === "work" && (
            <div className="grid grid-cols-2 gap-2.5 flex-1 min-h-0">
              <div className="bg-[#FFFFFF] border border-[#E1DFDD] rounded-[2px] flex flex-col min-h-0">
                <div className="px-3 py-2 bg-[#F8F8F8] border-b border-[#EAEAEA] shrink-0">
                  <div className="text-xs font-semibold text-[#252423]">
                    My Daily Tasks ({dailyTasks.length})
                  </div>
                  <div className="text-[11px] text-[#605E5C]">
                    New &amp; Active Tasks assigned to you
                  </div>
                </div>
                <div className="flex-1 min-h-0 overflow-auto p-2 space-y-1.5 bg-[#F8F8F8]/40">
                  {dailyTasks
                    .filter((i) =>
                      !searchText.trim()
                        ? true
                        : getFieldString(i, "System.Title")
                            .toLowerCase()
                            .includes(searchText.trim().toLowerCase()) ||
                          String(i.id).includes(searchText.trim()),
                    )
                    .map((item) => (
                      <KanbanCard key={`dt-${item.id}`} item={item} />
                    ))}
                  {dailyTasks.length === 0 && (
                    <div className="py-10 text-center text-xs text-[#605E5C]">
                      No New or Active Tasks assigned to you.
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-[#FFFFFF] border border-[#E1DFDD] rounded-[2px] flex flex-col min-h-0">
                <div className="px-3 py-2 bg-[#F8F8F8] border-b border-[#EAEAEA] flex items-center justify-between gap-2 shrink-0 flex-wrap">
                  <div>
                    <div className="text-xs font-semibold text-[#252423]">
                      Assigned Work Items ({visibleWorkItems.length})
                    </div>
                    <div className="text-[11px] text-[#605E5C]">
                      Bugs, Features, User Stories (Tasks excluded)
                    </div>
                  </div>
                  <div className="flex items-center gap-1 flex-wrap">
                    <FilterChip
                      active={workItemTypeFilter === "ALL"}
                      onClick={() => setWorkItemTypeFilter("ALL")}
                      label={`All (${workItems.length})`}
                    />
                    {workItemTypes.map(([type, count]) => (
                      <FilterChip
                        key={type}
                        active={workItemTypeFilter === type}
                        onClick={() => setWorkItemTypeFilter(type)}
                        label={`${type} (${count})`}
                      />
                    ))}
                  </div>
                </div>
                <div className="flex-1 min-h-0 overflow-auto">
                  <WorkItemTable items={visibleWorkItems} />
                </div>
              </div>
            </div>
          )}

          {activeSection === "sprint" && (
            <div className="flex-1 min-h-0 flex flex-col gap-2">
              <div className="bg-[#F8F8F8] border border-[#E1DFDD] rounded-[2px] px-3 py-2 flex items-center justify-between gap-3 shrink-0 flex-wrap">
                <div>
                  <div className="text-sm font-semibold text-[#252423]">
                    {currentSprint?.name ?? "Current Sprint"}
                  </div>
                  <div className="text-xs text-[#605E5C]">
                    Team {AZURE_DEVOPS_CONFIG.team} ·{" "}
                    {formatShortDate(currentSprint?.attributes.startDate)} –{" "}
                    {formatShortDate(currentSprint?.attributes.finishDate)}
                    {daysLeft !== null ? ` · ${daysLeft} days remaining` : ""}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <FilterChip
                    active={sprintOnlyMine}
                    onClick={() => setSprintOnlyMine((v) => !v)}
                    label={`Assigned to Me (${sprintStats.myCount})`}
                  />
                  <FilterChip
                    active={sprintStateFilter === "ALL"}
                    onClick={() => setSprintStateFilter("ALL")}
                    label={`All (${sprintStats.total})`}
                  />
                  <FilterChip
                    active={sprintStateFilter === "NEW_ACTIVE"}
                    onClick={() => setSprintStateFilter("NEW_ACTIVE")}
                    label="New & Active"
                  />

                  <div className="flex border border-[#E1DFDD] rounded-[2px] bg-[#FFFFFF] overflow-hidden ml-2">
                    <button
                      onClick={() => setSprintViewMode("board")}
                      className={`flex items-center gap-1 text-xs px-2.5 py-1 font-medium ${FOCUS_RING} ${
                        sprintViewMode === "board"
                          ? "bg-[#0078D4] text-white"
                          : "text-[#605E5C] hover:bg-[#F4F4F4]"
                      }`}
                    >
                      <Kanban className="w-3.5 h-3.5" aria-hidden="true" />
                      Board
                    </button>
                    <button
                      onClick={() => setSprintViewMode("table")}
                      className={`flex items-center gap-1 text-xs px-2.5 py-1 font-medium ${FOCUS_RING} ${
                        sprintViewMode === "table"
                          ? "bg-[#0078D4] text-white"
                          : "text-[#605E5C] hover:bg-[#F4F4F4]"
                      }`}
                    >
                      <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Table
                    </button>
                  </div>
                </div>
              </div>

              {sprintViewMode === "board" ? (
                <div className="grid grid-cols-3 gap-2.5 flex-1 min-h-0">
                  <KanbanColumn
                    title="New"
                    count={sprintColumns.colNew.length}
                    items={sprintColumns.colNew}
                  />
                  <KanbanColumn
                    title="Active / In Progress"
                    count={sprintColumns.colActive.length}
                    items={sprintColumns.colActive}
                  />
                  <KanbanColumn
                    title="Resolved / Done"
                    count={sprintColumns.colDone.length}
                    items={sprintColumns.colDone}
                  />
                </div>
              ) : (
                <div className="flex-1 min-h-0 bg-[#FFFFFF] border border-[#E1DFDD] rounded-[2px] overflow-auto">
                  <WorkItemTable items={visibleSprintItems} showAssignee />
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {showPatModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pat-modal-title"
          className="fixed inset-0 z-50 bg-[#252423]/40 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-[#FFFFFF] border border-[#E1DFDD] rounded-[2px] p-4">
            <div className="flex items-center justify-between pb-2 border-b border-[#EAEAEA]">
              <div className="flex items-center gap-2">
                <KeyRound
                  className="w-4 h-4 text-[#0078D4]"
                  aria-hidden="true"
                />
                <h2
                  id="pat-modal-title"
                  className="text-sm font-semibold text-[#252423]"
                >
                  Connect Azure DevOps
                </h2>
              </div>
              {patConfigured && (
                <button
                  onClick={() => setShowPatModal(false)}
                  className={`text-xs text-[#605E5C] hover:text-[#252423] px-1.5 py-0.5 ${FOCUS_RING}`}
                >
                  Close
                </button>
              )}
            </div>

            <p className="mt-2.5 text-xs text-[#605E5C] leading-relaxed">
              Your Personal Access Token is stored{" "}
              <strong className="text-[#252423]">only in your browser&apos;s localStorage</strong>{" "}
              on this device and is never included in the deployed bundle.
            </p>

            <form onSubmit={handleSavePat} className="mt-3 space-y-3">
              <div>
                <label
                  htmlFor="azure-pat-input"
                  className="block text-xs font-medium text-[#252423] mb-1"
                >
                  Azure DevOps PAT ({AZURE_DEVOPS_CONFIG.organization})
                </label>
                <input
                  id="azure-pat-input"
                  type="password"
                  value={patInput}
                  onChange={(e) => setPatInput(e.target.value)}
                  placeholder="Paste your Azure DevOps PAT..."
                  autoFocus
                  className={`w-full bg-[#FFFFFF] border border-[#E1DFDD] rounded-[2px] px-2.5 py-1.5 text-xs text-[#252423] placeholder:text-[#605E5C] focus:border-[#0078D4] focus:outline-none ${FOCUS_RING}`}
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                {patConfigured ? (
                  <button
                    type="button"
                    onClick={handleDisconnectPat}
                    className={`flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-[2px] border border-[#F1BBBC] bg-[#FDE7E9] text-[#A4262C] font-medium hover:bg-[#fbd5d8] ${FOCUS_RING}`}
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    Disconnect
                  </button>
                ) : (
                  <span />
                )}

                <button
                  type="submit"
                  disabled={!patInput.trim()}
                  className={`text-xs px-3 py-1.5 rounded-[2px] bg-[#0078D4] hover:bg-[#106EBE] text-white font-medium disabled:opacity-50 ${FOCUS_RING}`}
                >
                  Save &amp; Connect
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function KpiCell({
  label,
  value,
  sub,
  accent,
  onClick,
}: {
  label: string;
  value: number;
  sub: string;
  accent: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`text-left bg-[#F8F8F8] hover:bg-[#F4F4F4] border border-[#E1DFDD] rounded-[2px] px-3 py-1.5 transition-colors ${FOCUS_RING}`}
    >
      <div className="text-[11px] font-medium text-[#605E5C] truncate">
        {label}
      </div>
      <div className={`text-xl font-semibold tabular-nums leading-tight ${accent}`}>
        {value}
      </div>
      <div className="text-[11px] text-[#605E5C] truncate">{sub}</div>
    </button>
  );
}

function FilterChip({
  active,
  onClick,
  label,
  icon,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  icon?: React.ReactNode;
}) {
  return (
    <button
      aria-pressed={active}
      onClick={onClick}
      className={`shrink-0 flex items-center gap-1 text-xs px-2.5 py-1 rounded-[2px] border font-medium transition-colors ${FOCUS_RING} ${
        active
          ? "bg-[#0078D4] border-[#0078D4] text-white"
          : "bg-[#FFFFFF] border-[#E1DFDD] text-[#252423] hover:bg-[#F4F4F4]"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function PrTable({
  prs,
  currentUserId,
  mode,
}: {
  prs: ProjectPullRequest[];
  currentUserId: string | null;
  mode: "created" | "review";
}) {
  if (prs.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-[#605E5C]">
        No matching pull requests.
      </div>
    );
  }

  return (
    <table className="w-full text-left border-collapse text-xs">
      <thead className="sticky top-0 bg-[#F8F8F8] border-b border-[#EAEAEA] text-[#605E5C]">
        <tr>
          <th className="py-1.5 px-2.5 font-semibold w-16">ID</th>
          <th className="py-1.5 px-2 font-semibold">Title &amp; Branch</th>
          <th className="py-1.5 px-2 font-semibold w-36">Repository</th>
          <th className="py-1.5 px-2 font-semibold w-24">
            {mode === "created" ? "Approvals" : "Status"}
          </th>
          <th className="py-1.5 px-2.5 font-semibold w-20 text-right">Age</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-[#EAEAEA]">
        {prs.map((pr) => {
          const myReviewer = currentUserId
            ? (pr.reviewers ?? []).find((r) => r.id === currentUserId)
            : undefined;
          const approvedCount = (pr.reviewers ?? []).filter(
            (r) => r.vote >= 5,
          ).length;

          return (
            <tr
              key={`${mode}-${pr.pullRequestId}`}
              className="hover:bg-[#F8F8F8] transition-colors"
            >
              <td className="py-1.5 px-2.5 align-top tabular-nums text-[#605E5C]">
                <a
                  href={buildPrWebUrl(pr)}
                  target="_blank"
                  rel="noreferrer"
                  className={`text-[#0078D4] hover:underline font-medium ${FOCUS_RING}`}
                >
                  #{pr.pullRequestId}
                </a>
              </td>
              <td className="py-1.5 px-2 align-top min-w-0">
                <a
                  href={buildPrWebUrl(pr)}
                  target="_blank"
                  rel="noreferrer"
                  className={`font-medium text-[#252423] hover:text-[#0078D4] line-clamp-1 ${FOCUS_RING}`}
                >
                  {pr.title}
                </a>
                <div className="text-[11px] text-[#605E5C] flex items-center gap-1 mt-0.5 truncate">
                  <GitBranch className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {stripRefsPrefix(pr.sourceRefName)} →{" "}
                    {stripRefsPrefix(pr.targetRefName)}
                  </span>
                  {mode === "review" && (
                    <span className="shrink-0">
                      · {pr.createdBy?.displayName}
                    </span>
                  )}
                </div>
              </td>
              <td className="py-1.5 px-2 align-top">
                <span className="inline-block text-[11px] px-1.5 py-0.5 rounded-full bg-[#EFF6FC] text-[#005A9E] border border-[#C7E0F4] truncate max-w-[130px]">
                  {pr.repository?.name ?? pr.projectName}
                </span>
              </td>
              <td className="py-1.5 px-2 align-top">
                {mode === "created" ? (
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-full border ${
                      approvedCount > 0
                        ? "bg-[#DFF6DD] text-[#107C10] border-[#BAE8B7]"
                        : "bg-[#F4F4F4] text-[#605E5C] border-[#E1DFDD]"
                    }`}
                  >
                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                    {approvedCount}
                  </span>
                ) : (
                  myReviewer && (
                    <span
                      className={`inline-block text-[11px] px-1.5 py-0.5 rounded-full border ${
                        myReviewer.vote >= 5
                          ? "bg-[#DFF6DD] text-[#107C10] border-[#BAE8B7]"
                          : myReviewer.vote < 0
                            ? "bg-[#FDE7E9] text-[#A4262C] border-[#F1BBBC]"
                            : "bg-[#FFF4CE] text-[#8A5000] border-[#F5DFA0]"
                      }`}
                    >
                      {myReviewer.vote >= 5
                        ? "Approved"
                        : myReviewer.vote < 0
                          ? "Changes"
                          : "Pending"}
                    </span>
                  )
                )}
              </td>
              <td className="py-1.5 px-2.5 align-top text-right text-[#605E5C] tabular-nums">
                {formatRelativeTime(pr.creationDate)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function WorkItemTable({
  items,
  showAssignee = false,
}: {
  items: WorkItem[];
  showAssignee?: boolean;
}) {
  if (items.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-[#605E5C]">
        No matching work items.
      </div>
    );
  }

  return (
    <table className="w-full text-left border-collapse text-xs">
      <thead className="sticky top-0 bg-[#F8F8F8] border-b border-[#EAEAEA] text-[#605E5C]">
        <tr>
          <th className="py-1.5 px-2.5 font-semibold w-16">ID</th>
          <th className="py-1.5 px-2 font-semibold w-24">Type</th>
          <th className="py-1.5 px-2 font-semibold">Title</th>
          <th className="py-1.5 px-2 font-semibold w-24">State</th>
          {showAssignee && (
            <th className="py-1.5 px-2 font-semibold w-32">Assigned To</th>
          )}
          <th className="py-1.5 px-2.5 font-semibold w-20 text-right">
            Updated
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-[#EAEAEA]">
        {items.map((item) => {
          const type = getFieldString(item, "System.WorkItemType", "Item");
          const state = getFieldString(item, "System.State", "Active");
          const title = getFieldString(item, "System.Title");
          const assignee = getFieldString(
            item,
            "System.AssignedTo",
            "Unassigned",
          );
          const changedDate = getFieldString(item, "System.ChangedDate");

          return (
            <tr key={item.id} className="hover:bg-[#F8F8F8] transition-colors">
              <td className="py-1.5 px-2.5 align-top tabular-nums">
                <a
                  href={buildWorkItemWebUrl(item.id)}
                  target="_blank"
                  rel="noreferrer"
                  className={`text-[#0078D4] hover:underline font-medium ${FOCUS_RING}`}
                >
                  #{item.id}
                </a>
              </td>
              <td className="py-1.5 px-2 align-top">
                <span
                  className={`inline-block text-[11px] px-1.5 py-0.5 rounded-full border font-medium ${getTypePillClass(type)}`}
                >
                  {type}
                </span>
              </td>
              <td className="py-1.5 px-2 align-top min-w-0">
                <a
                  href={buildWorkItemWebUrl(item.id)}
                  target="_blank"
                  rel="noreferrer"
                  className={`font-medium text-[#252423] hover:text-[#0078D4] line-clamp-1 ${FOCUS_RING}`}
                >
                  {title}
                </a>
              </td>
              <td className="py-1.5 px-2 align-top">
                <span
                  className={`inline-block text-[11px] px-1.5 py-0.5 rounded-full border font-medium ${getStatePillClass(state)}`}
                >
                  {state}
                </span>
              </td>
              {showAssignee && (
                <td className="py-1.5 px-2 align-top text-[#605E5C] truncate max-w-[120px]">
                  {assignee}
                </td>
              )}
              <td className="py-1.5 px-2.5 align-top text-right text-[#605E5C] tabular-nums">
                {formatRelativeTime(changedDate)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function KanbanColumn({
  title,
  count,
  items,
}: {
  title: string;
  count: number;
  items: WorkItem[];
}) {
  return (
    <div className="bg-[#F4F4F4] border border-[#E1DFDD] rounded-[2px] flex flex-col min-h-0">
      <div className="px-2.5 py-1.5 border-b border-[#E1DFDD] flex items-center justify-between shrink-0 bg-[#F8F8F8]">
        <span className="text-xs font-semibold text-[#252423]">{title}</span>
        <span className="text-[11px] px-1.5 py-0.2 rounded-full bg-[#EAEAEA] text-[#605E5C] font-medium tabular-nums">
          {count}
        </span>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5">
        {items.map((item) => (
          <KanbanCard key={`kb-${item.id}`} item={item} showAssignee />
        ))}
        {items.length === 0 && (
          <div className="py-8 text-center text-xs text-[#605E5C]">
            No items
          </div>
        )}
      </div>
    </div>
  );
}

function KanbanCard({
  item,
  showAssignee = false,
}: {
  item: WorkItem;
  showAssignee?: boolean;
}) {
  const type = getFieldString(item, "System.WorkItemType", "Item");
  const state = getFieldString(item, "System.State", "Active");
  const title = getFieldString(item, "System.Title");
  const assignee = getFieldString(item, "System.AssignedTo", "Unassigned");

  return (
    <a
      href={buildWorkItemWebUrl(item.id)}
      target="_blank"
      rel="noreferrer"
      className={`block bg-[#FFFFFF] hover:bg-[#F8F8F8] border border-[#E1DFDD] border-l-[3px] ${getLeftStripColor(
        type,
      )} rounded-[2px] p-2 transition-colors ${FOCUS_RING}`}
    >
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`text-[10px] px-1.5 py-0.2 rounded-full border font-medium ${getTypePillClass(type)}`}
          >
            {type}
          </span>
          <span className="text-[11px] text-[#605E5C] tabular-nums">
            #{item.id}
          </span>
        </div>
        <span
          className={`text-[10px] px-1.5 py-0.2 rounded-full border font-medium shrink-0 ${getStatePillClass(state)}`}
        >
          {state}
        </span>
      </div>

      <p className="mt-1.5 text-xs font-medium text-[#252423] leading-snug line-clamp-2">
        {title}
      </p>

      {showAssignee && (
        <div className="mt-1.5 text-[11px] text-[#605E5C] truncate">
          {assignee}
        </div>
      )}
    </a>
  );
}
