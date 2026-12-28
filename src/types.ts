export type AIProvider = 'server_gemini' | 'gemini' | 'openai' | 'anthropic' | 'custom';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface ProviderKeyConfig {
  apiKey: string;
  model: string;
  baseUrl: string;
}

export type CustomPresetSlot =
  | 'openrouter'
  | 'deepseek'
  | 'groq'
  | 'vercel'
  | 'cerebras'
  | 'sambanova'
  | 'freemodel'
  | 'custom';

export type MultiModelMode = 'failover' | 'synthesize';

export type AITaskProfile =
  | 'simple'
  | 'coding'
  | 'review'
  | 'chat'
  | 'roadmap'
  | 'image';

export interface AIKeyEntry {
  id: string;
  label: string;
  provider: Exclude<AIProvider, 'server_gemini'>;
  apiKey: string;
  model: string;
  baseUrl: string;
  enabled: boolean;
  /** Whether this key participates in simple/lightweight chat requests */
  useForSimple?: boolean;
  /** Whether this key is checked for the code editor & coding tasks */
  useForCoding?: boolean;
  /** Whether this key is assigned to code/project review & audits */
  useForReview?: boolean;
  /** Whether this key is assigned to AI chat & advisors */
  useForChat?: boolean;
  /** Whether this key is assigned to roadmap, ideas & launch-guide generation */
  useForRoadmap?: boolean;
  /** Whether this key is designated for image generation (can be combined with image-only) */
  useForImage?: boolean;
  /** Full list of models discovered from the provider's /models endpoint */
  discoveredModels?: string[];
  /** Subset of discoveredModels explicitly advertised as free / zero-cost */
  freeModels?: string[];
  /** Total model count reported by the provider's /models endpoint */
  totalModelsCount?: number;
  /** ISO timestamp of the last model catalog sync */
  modelsSyncedAt?: string;
}

export interface AISettings {
  provider: AIProvider;
  model: string;
  baseUrl: string;
  apiKey: string;
  githubToken: string;
  providerConfigs?: Partial<Record<Exclude<AIProvider, 'server_gemini'>, ProviderKeyConfig>>;
  customPresetConfigs?: Partial<Record<CustomPresetSlot, ProviderKeyConfig>>;
  keyPool?: AIKeyEntry[];
  multiModelMode?: MultiModelMode;
  /** Optional explicit override profile; when omitted, each section uses its natural default */
  activeTaskProfile?: AITaskProfile;
  simpleMultiMode?: MultiModelMode;
  codingMultiMode?: MultiModelMode;
  /** Number of pool keys to run in parallel in multi-key mode (1 = failover only, 2-5 = concurrent synthesis with auto-replacement) */
  parallelKeyCount?: number;
}

export interface RepoCommit {
  hash: string;
  date: string;
  message: string;
}

export type CommitFileChangeStatus = 'added' | 'modified' | 'deleted' | 'renamed';

export interface CommitChangedFile {
  path: string;
  status: CommitFileChangeStatus;
}

export interface RepoSummary {
  id: string;
  url: string;
  owner: string;
  repo: string;
  branch: string;
  lastSyncedAt: string;
  lastEditedAt?: string;
  fileCount: number;
  lastCommit: string;
  commits: RepoCommit[];
  latestCommitFiles?: CommitChangedFile[];
  isLocalScratch?: boolean;
}

export interface TreeEntry {
  path: string;
  name: string;
  type: 'file' | 'dir';
  size?: number;
  changeStatus?: CommitFileChangeStatus;
}

export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'pdf' | 'text';
  data?: string;
  textContent?: string;
}

export type ChatArtifactKind =
  | 'json'
  | 'markdown'
  | 'html'
  | 'pdf_html'
  | 'csv'
  | 'svg'
  | 'text'
  | 'code';

export interface ChatArtifact {
  id: string;
  filename: string;
  mimeType: string;
  kind: ChatArtifactKind;
  content: string;
  title?: string;
}

export interface GeneratedChatImage {
  id: string;
  prompt: string;
  dataUrl: string;
  mimeType: string;
  aspectRatio?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  referencedFiles?: string[];
  attachments?: ChatAttachment[];
  artifacts?: ChatArtifact[];
  generatedImages?: GeneratedChatImage[];
  modelsUsed?: string[];
}

export type PriorityLevel = 'critical' | 'high' | 'medium' | 'low';

export interface GoalItem {
  id: string;
  title: string;
  description: string;
  priority: PriorityLevel;
  done: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StageItem {
  id: string;
  title: string;
  description: string;
  priority?: PriorityLevel;
  acceptanceCriteria?: string[];
  targetFiles: string[];
  prompt: string;
  commitMessage: string;
  done: boolean;
  autoChecked?: boolean;
  autoNote?: string;
  aiTask?: string;
  userTask?: string;
  stackTags?: string[];
  skillsUsed?: string[];
  relatedIdeaIds?: string[];
  relatedIdeaNumbers?: number[];
  relatedGoalIds?: string[];
  chatHistory?: ChatMessage[];
}

export interface RoadmapPhase {
  id: string;
  title: string;
  description: string;
  stages: StageItem[];
}

export interface RoadmapGoalRequirement {
  requirement: string;
  stageIds: string[];
}

export interface ProjectRoadmap {
  summary: string;
  visionNotes: string;
  phases: RoadmapPhase[];
  targetStack?: string[];
  activeSkills?: string[];
  goalRequirements?: RoadmapGoalRequirement[];
  updatedAt: string;
}

export type IdeaStatus = 'idea' | 'planned' | 'done';

export type IdeaCategory =
  | 'ui'
  | 'feature'
  | 'backend'
  | 'seo'
  | 'performance'
  | 'content'
  | 'security'
  | 'monetization'
  | 'other';

export interface IdeaItem {
  id: string;
  number?: number;
  title: string;
  description: string;
  priority: PriorityLevel;
  status: IdeaStatus;
  category?: IdeaCategory;
  targetSection?: string;
  goalId?: string;
  prompt?: string;
  targetFiles?: string[];
  commitMessage?: string;
  chatHistory?: ChatMessage[];
  autoChecked?: boolean;
  autoNote?: string;
  createdAt: string;
}

export interface AISuggestedIdea {
  id: string;
  title: string;
  description: string;
  reason?: string;
  priority: PriorityLevel;
  category?: IdeaCategory;
  targetSection?: string;
  prompt?: string;
  targetFiles?: string[];
  commitMessage?: string;
  createdAt: string;
}

export type IdeaEvaluationVerdict = 'good' | 'needs_refinement' | 'risky';

export interface IdeaEvaluation {
  verdict: IdeaEvaluationVerdict;
  verdictLabel: string;
  valueAnalysis: string;
  technicalFit: string;
  risksAndCosts: string;
  recommendation: string;
  readyToAdd: boolean;
  suggestedIdea: {
    title: string;
    description: string;
    priority: PriorityLevel;
    prompt?: string;
    targetFiles?: string[];
    commitMessage?: string;
  } | null;
}

export interface IssueItem {
  id: string;
  title: string;
  severity: PriorityLevel;
  category: string;
  whyProblem: string;
  solution: string;
  targetFiles: string[];
  prompt: string;
  commitMessage: string;
  status: 'open' | 'resolved';
  resolvedNote?: string;
  resolvedCommit?: string;
  chatHistory?: ChatMessage[];
}

export interface ProjectCritique {
  overview: string;
  strengths: string[];
  weaknesses: string[];
  architectureNotes: string;
  nextPriority: string;
  reviewedAt: string;
  commitHash?: string;
  referencedFiles?: string[];
}

export interface AuditDimensionScore {
  id: string;
  label: string;
  score: number;
  reason: string;
}

export interface AuditMissingItem {
  title: string;
  category: string;
  whyNeeded: string;
  priority: PriorityLevel;
}

export interface AuditWeakness {
  area: string;
  problem: string;
  impact: string;
  fix: string;
}

export interface AuditSuggestedIdea {
  title: string;
  description: string;
  impact: string;
  priority: PriorityLevel;
}

export interface ProjectAudit {
  isComplete: boolean;
  verdict: 'ready' | 'almost_ready' | 'incomplete';
  verdictLabel: string;
  overallScore: number;
  summary: string;
  scores: AuditDimensionScore[];
  monetizationNotes: string;
  missingItems: AuditMissingItem[];
  weaknesses: AuditWeakness[];
  suggestedIdeas: AuditSuggestedIdea[];
  auditedAt: string;
  commitHash?: string;
  repoId?: string;
  referencedFiles?: string[];
}

export interface MonetizationRevenueModel {
  title: string;
  howItWorks: string;
  priceRange: string;
  fitLevel: 'best' | 'good' | 'later';
  effort: 'low' | 'medium' | 'high';
}

export interface MonetizationActionStep {
  id: string;
  step: string;
  detail: string;
  priority: PriorityLevel;
  timeframe: string;
  targetFiles?: string[];
  prompt: string;
  commitMessage: string;
  done: boolean;
  autoChecked?: boolean;
  autoNote?: string;
  resolvedCommit?: string;
}

export interface MonetizationIdea {
  title: string;
  description: string;
  expectedImpact: string;
  priority: PriorityLevel;
  prompt?: string;
}

export interface MonetizationIdeaEvaluation {
  ideaTitle: string;
  riskLevel: 'high' | 'medium' | 'low';
  verdict: string;
  reason: string;
  betterAlternative: string;
}

export interface MonetizationAnalysis {
  isMonetizable: boolean;
  verdict: 'high' | 'medium' | 'low';
  verdictLabel: string;
  score: number;
  summary: string;
  targetCustomers: string[];
  revenueModels: MonetizationRevenueModel[];
  blockers: string[];
  ideaEvaluations?: MonetizationIdeaEvaluation[];
  actionPlan: MonetizationActionStep[];
  practicalIdeas: MonetizationIdea[];
  analyzedAt: string;
  commitHash?: string;
  referencedFiles?: string[];
}

export type BackendConnectionStatus = 'connected' | 'partial' | 'disconnected';

export type BackendPartKind =
  | 'api_route'
  | 'database'
  | 'service'
  | 'auth'
  | 'middleware'
  | 'config'
  | 'storage';

export interface BackendDetectedEndpoint {
  method: string;
  path: string;
  filePath: string;
  calledBy: string[];
}

export interface BackendDetectedPart {
  id: string;
  kind: BackendPartKind;
  label: string;
  filePath: string;
  summary: string;
  methods?: string[];
  connectedFrontends: string[];
}

export interface BackendScanFrontendFile {
  filePath: string;
  calledEndpoints: string[];
  usesLocalStorage: boolean;
  usesExternalBackend: boolean;
  status: BackendConnectionStatus;
}

export interface BackendScanSnapshot {
  stack: string[];
  hasDatabase: boolean;
  hasAuth: boolean;
  hasApiRoutes: boolean;
  endpoints: BackendDetectedEndpoint[];
  backendParts: BackendDetectedPart[];
  frontendFiles: BackendScanFrontendFile[];
  stats: {
    endpointCount: number;
    backendFileCount: number;
    connectedFrontendCount: number;
    partialFrontendCount: number;
    disconnectedFrontendCount: number;
  };
  scannedAt: string;
}

export interface BackendGuideStep {
  title: string;
  detail: string;
  filePath?: string;
}

export interface BackendSectionMapping {
  id: string;
  name: string;
  status: BackendConnectionStatus;
  connectionSummary: string;
  frontendFiles: string[];
  backendFiles: string[];
  endpoints: string[];
  missingBackend: string;
  priority: PriorityLevel;
  steps: BackendGuideStep[];
  aiTask?: string;
  userTask?: string;
  prompt: string;
  commitMessage: string;
  done: boolean;
}

export interface BackendBeginnerSummary {
  doneWell: string[];
  missingOrNeedsWork: string[];
  whatToDoRightNow: string[];
}

export interface BackendAnalysis {
  summary: string;
  overallStatus: 'full_backend' | 'hybrid' | 'mostly_frontend';
  overallStatusLabel: string;
  stack: string[];
  detectedEndpoints: BackendDetectedEndpoint[];
  backendParts: BackendDetectedPart[];
  sections: BackendSectionMapping[];
  recommendedNextSteps: string[];
  beginnerSummary?: BackendBeginnerSummary;
  analyzedAt: string;
  commitHash?: string;
  referencedFiles?: string[];
}

export interface BrowserAssetCheck {
  url: string;
  kind: 'script' | 'stylesheet' | 'manifest' | 'icon';
  status: number;
  ok: boolean;
  latencyMs: number;
}

export interface BrowserProbeResult {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  ok: boolean;
  latencyMs: number;
  isHttps: boolean;
  contentType: string;
  redirectChain: string[];
  canEmbedInIframe: boolean;
  securityHeaders: {
    hasCsp: boolean;
    hasHsts: boolean;
    hasXContentTypeOptions: boolean;
    hasReferrerPolicy: boolean;
    xFrameOptions?: string;
  };
  dom: {
    lang: string;
    dir: string;
    title: string;
    description: string;
    viewport: string;
    hasCanonical: boolean;
    hasOpenGraph: boolean;
    hasManifest: boolean;
    h1Count: number;
    buttonCount: number;
    emptyButtons: number;
    linkCount: number;
    deadLinks: number;
    formCount: number;
    inputCount: number;
    imageCount: number;
    imagesMissingAlt: number;
    externalScriptCount: number;
    duplicateIds: string[];
    visibleTextChars: number;
  };
  assetChecks: BrowserAssetCheck[];
  hints: string[];
  probedAt: string;
}

export interface BrowserTestReport {
  url: string;
  viewport: 'mobile' | 'tablet' | 'desktop';
  score: number;
  summary: string;
  workingWell: string[];
  manualChecklist: string[];
  issues: Array<Omit<IssueItem, 'id' | 'status' | 'chatHistory'>>;
  probe: BrowserProbeResult;
  hasScreenshot?: boolean;
  usedRepoContext?: boolean;
  analyzedAt: string;
}

export type DesignAuditCategory =
  | 'anti_slop'
  | 'responsive'
  | 'typography_color'
  | 'motion'
  | 'discoverability';

export interface DesignAuditIssue {
  id: string;
  title: string;
  category: DesignAuditCategory;
  severity: PriorityLevel;
  whyProblem: string;
  fixSummary: string;
  targetFiles: string[];
  prompt: string;
  done?: boolean;
}

export interface DesignResponsiveAudit {
  overallScore: number;
  visualScore: number;
  responsiveScore: number;
  motionScore: number;
  summary: string;
  strengths: string[];
  activeSkillsUsed?: string[];
  detectedStack?: string[];
  issues: DesignAuditIssue[];
  analyzedAt: string;
  commitHash?: string;
  referencedFiles?: string[];
}

export interface ProjectReview {
  critique: ProjectCritique | null;
  issues: IssueItem[];
  audit?: ProjectAudit | null;
  monetization?: MonetizationAnalysis | null;
  backendAnalysis?: BackendAnalysis | null;
  designAudit?: DesignResponsiveAudit | null;
  browserTest?: BrowserTestReport | null;
  liveUrl?: string;
  chatHistory?: ChatMessage[];
  monetizationChatHistory?: ChatMessage[];
  backendChatHistory?: ChatMessage[];
  lastCheckedCommit?: string;
  lastReviewedCommit?: string;
  lastReviewedRepoId?: string;
}

export interface SyncReport {
  summary: string;
  checkedAt: string;
  commitHash?: string;
  completedStageIds: Array<{ id: string; note: string }>;
  completedIdeaIds: Array<{ id: string; note: string }>;
  resolvedIssueIds: Array<{ id: string; note: string; commit?: string }>;
  completedMonetizationStepIds?: Array<{ id: string; note: string; commit?: string }>;
  flaggedNotes: Array<{ target: string; note: string }>;
  newIssues: Array<Omit<IssueItem, 'id' | 'status' | 'chatHistory'>>;
  referencedFiles?: string[];
}

export interface ComponentStyleIssue {
  area: string;
  problem: string;
  suggestion: string;
  severity: PriorityLevel;
}

export interface ComponentDesignReview {
  filePath: string;
  mode: 'critique' | 'restyle';
  userRequest?: string;
  score: number;
  summary: string;
  strengths: string[];
  styleIssues: ComponentStyleIssue[];
  modernizationIdeas: string[];
  changeExplanation?: string;
  prompt: string;
  commitMessage: string;
  updatedCode?: string;
  diffStats?: { added: number; removed: number };
  updatedAt: string;
}

export type EditorSkillSourceType = 'preset' | 'github' | 'manual';

export type EditorSkillCategory =
  | 'design_system'
  | 'anti_slop'
  | 'components'
  | 'illustration'
  | 'code_quality'
  | 'custom';

export interface EditorSkillItem {
  id: string;
  name: string;
  repoUrl?: string;
  repoSlug?: string;
  category: EditorSkillCategory;
  sourceType: EditorSkillSourceType;
  description: string;
  instructions: string;
  enabled: boolean;
  installedAt: string;
  syncedAt?: string;
  syncedFiles?: string[];
}

export type LaunchGuideSectionId =
  | 'localRun'
  | 'github'
  | 'deploy'
  | 'goLive'
  | 'backend'
  | 'media';

export interface LaunchGuideStep {
  title: string;
  detail: string;
  command?: string;
}

export interface LaunchGuideEnvVar {
  name: string;
  description: string;
  required: boolean;
}

export interface LaunchGuideSection {
  id: LaunchGuideSectionId;
  title: string;
  summary: string;
  needed: boolean;
  statusLabel: string;
  steps: LaunchGuideStep[];
  tips?: string[];
}

export interface ProjectLaunchGuide {
  readyLabel: string;
  summary: string;
  stack: string[];
  hasBackend: boolean;
  envVars: LaunchGuideEnvVar[];
  sections: LaunchGuideSection[];
  codeReadyPercent: number;
  referencedFiles: string[];
  generatedAt: string;
}

export interface ProjectData {
  id: string;
  name: string;
  repoUrl: string;
  repoId?: string;
  repoMeta?: RepoSummary;
  mainGoal?: string;
  goalChatHistory?: ChatMessage[];
  ideas: string;
  goals?: GoalItem[];
  ideaItems?: IdeaItem[];
  aiSuggestedIdeas?: AISuggestedIdea[];
  ideasChatHistory?: ChatMessage[];
  roadmap: ProjectRoadmap;
  review?: ProjectReview;
  designReviews?: Record<string, ComponentDesignReview>;
  editorSkills?: EditorSkillItem[];
  launchGuide?: ProjectLaunchGuide;
  lastSyncReport?: SyncReport | null;
  chatHistory: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export type ActiveTab = 'roadmap' | 'review' | 'design' | 'ideas' | 'chat' | 'repo' | 'settings';
