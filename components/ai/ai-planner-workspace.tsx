'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  BookOpen,
  History,
  Trees,
  FolderCheck,
  Globe2,
  Plus,
  Upload,
  RefreshCw,
  FileDown,
  Printer,
  BookmarkPlus,
  Trash2,
  Pencil,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Clock,
  MapPin,
  ShieldAlert,
  PackageCheck,
  FileText,
  Link2,
  ExternalLink,
  X,
  Map as MapIcon,
  Compass,
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  Users,
  ClipboardList,
  Smartphone,
  CalendarPlus,
  Image as ImageIcon,
  Sun,
  CloudRain,
  Lock,
} from 'lucide-react';
import { GoogleSignIn } from '@/components/google-sign-in';
import { compressImageToWebpDataUrl } from '@/lib/image-compress';
import {
  downloadOfficialWordDoc,
  printOfficialDoc,
  renderOfficialDocHtml,
  type OfficialStudyPlan,
  type PlanExportVariant,
  type PlanMapMarker,
  type PlanScheduleStep,
} from '@/lib/official-doc-export';
import {
  applyEditedScheduleToPlan,
  buildCalendarEventPayloadFromPlan,
  buildInitialMapMarkersFromPlan,
  buildInitialRainyMarkersFromPlan,
  detectCalendarDateConflicts,
  extractRoadEdgesFromMarkers,
  isMarkersOutOfSyncWithSchedule,
  mergeParkResourcesIntoMapZones,
  renderAnnotatedMapToDataUrl,
  renderPlanWechatPosterToDataUrl,
  syncPlanSectionsWithSchedule,
  syncScheduleFromMarkers,
  type ParkMapRoadEdge,
  type ParkRouteTemplate,
} from '@/lib/park-map-route';
import { ParkMapRouteEditor } from '@/components/ai/park-map-route-editor';
import { ParkMapZoneAnnotator } from '@/components/ai/park-map-zone-annotator';
import { DemandAudioInputBar } from '@/components/ai/demand-audio-input-bar';
import type {
  KnowledgeEntry,
  KnowledgeScope,
  PlannerDemandInput,
} from '@/lib/ai-planner';
import {
  parseKnowledgeDocFile,
  renderPdfFirstPageToWebpDataUrl,
} from '@/lib/knowledge-doc-parser';
import {
  extractDemandFieldsFromText,
  type ExtractedDemandFields,
} from '@/lib/demand-auto-extract';
import {
  classifyWarehouseMaterial,
  type WarehouseMaterialLite,
} from '@/lib/warehouse-material-classify';
import {
  AUDIENCE_PROFILES,
  PLAN_DIRECTION_OPTIONS,
  inferAudienceProfile,
  matchResourcesForDemand,
  parseImportedKeywords,
} from '@/lib/demand-resource-match';

type MainTab = 'planner' | 'knowledge' | 'history';

type DemandFormState = {
  prompt: string;
  audience: string;
  peopleCount: string;
  durationHours: string;
  startTime: string;
  seasonOrDate: string;
  specialConstraints: string;
  suggestedTitle: string;
  audienceProfile: string;
  planDirections: string[];
  customKeywords: string[];
  useExternalReference: boolean;
  useWarehouseMaterials: boolean;
  selectedInternalCaseIds: string[];
  selectedExternalRefIds: string[];
  selectedWarehouseMaterials: string[];
};

const EMPTY_DEMAND_FORM: DemandFormState = {
  prompt: '',
  audience: '',
  peopleCount: '',
  durationHours: '',
  startTime: '',
  seasonOrDate: '',
  specialConstraints: '',
  suggestedTitle: '',
  audienceProfile: '',
  planDirections: [],
  customKeywords: [],
  useExternalReference: true,
  useWarehouseMaterials: true,
  selectedInternalCaseIds: [],
  selectedExternalRefIds: [],
  selectedWarehouseMaterials: [],
};

type SavedPlanRecord = {
  id: string;
  title: string;
  demand: PlannerDemandInput | null;
  plan: OfficialStudyPlan | null;
  generationMode: string;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
};

const LEGACY_DRAFT_PLAN_KEY = 'yanxue_planner_last_plan_v1';
const LEGACY_ROUTE_TEMPLATES_KEY = 'yanxue_park_route_templates_v1';
const LEGACY_CUSTOM_KEYWORDS_KEY = 'yanxue_planner_custom_keywords_v1';
const LEGACY_OWNER_EMAIL = 'y914426@gmail.com';
const DEFAULT_SAVED_KEYWORDS = ['不要游戏对抗', '围炉煮茶', '可带走伴手礼', '适合穿正装'];

function normalizeLocalOwnerKey(email?: string | null): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function getScopedStorageKey(prefix: string, ownerEmail: string): string {
  return `${prefix}:${normalizeLocalOwnerKey(ownerEmail)}`;
}

function migrateLegacyLocalKeyOnce(legacyKey: string, nextKey: string, ownerEmail: string) {
  if (typeof window === 'undefined') return;
  if (normalizeLocalOwnerKey(ownerEmail) !== LEGACY_OWNER_EMAIL) return;
  try {
    if (!window.localStorage.getItem(nextKey)) {
      const legacyVal = window.localStorage.getItem(legacyKey);
      if (legacyVal) {
        window.localStorage.setItem(nextKey, legacyVal);
      }
    }
    window.localStorage.removeItem(legacyKey);
  } catch {
    // 忽略本地存储异常
  }
}

function readLocalCustomKeywords(ownerEmail: string): string[] {
  if (typeof window === 'undefined' || !ownerEmail) return DEFAULT_SAVED_KEYWORDS;
  try {
    const key = getScopedStorageKey('yanxue_planner_custom_keywords_v2', ownerEmail);
    migrateLegacyLocalKeyOnce(LEGACY_CUSTOM_KEYWORDS_KEY, key, ownerEmail);
    const raw = window.localStorage.getItem(key);
    if (!raw) return DEFAULT_SAVED_KEYWORDS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 50)
      : DEFAULT_SAVED_KEYWORDS;
  } catch {
    return DEFAULT_SAVED_KEYWORDS;
  }
}

function saveLocalCustomKeywords(keywords: string[], ownerEmail: string) {
  if (typeof window === 'undefined' || !ownerEmail) return;
  try {
    const key = getScopedStorageKey('yanxue_planner_custom_keywords_v2', ownerEmail);
    window.localStorage.setItem(key, JSON.stringify(keywords.slice(0, 50)));
  } catch {
    // 忽略本地存储异常
  }
}

function readLocalRouteTemplates(ownerEmail: string): ParkRouteTemplate[] {
  if (typeof window === 'undefined' || !ownerEmail) return [];
  try {
    const key = getScopedStorageKey('yanxue_park_route_templates_v2', ownerEmail);
    migrateLegacyLocalKeyOnce(LEGACY_ROUTE_TEMPLATES_KEY, key, ownerEmail);
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ParkRouteTemplate[]) : [];
  } catch {
    return [];
  }
}

function saveLocalRouteTemplates(templates: ParkRouteTemplate[], ownerEmail: string) {
  if (typeof window === 'undefined' || !ownerEmail) return;
  try {
    const key = getScopedStorageKey('yanxue_park_route_templates_v2', ownerEmail);
    window.localStorage.setItem(key, JSON.stringify(templates.slice(0, 30)));
  } catch {
    // 忽略本地存储异常
  }
}

function readPlanFromLocalDraft(ownerEmail: string): OfficialStudyPlan | null {
  if (typeof window === 'undefined' || !ownerEmail) return null;
  try {
    const key = getScopedStorageKey('yanxue_planner_last_plan_v2', ownerEmail);
    migrateLegacyLocalKeyOnce(LEGACY_DRAFT_PLAN_KEY, key, ownerEmail);
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfficialStudyPlan | null;
    return parsed && parsed.docTitle ? parsed : null;
  } catch {
    return null;
  }
}

function savePlanToLocalDraft(plan: OfficialStudyPlan, ownerEmail: string) {
  if (typeof window === 'undefined' || !ownerEmail) return;
  try {
    const key = getScopedStorageKey('yanxue_planner_last_plan_v2', ownerEmail);
    const slim: OfficialStudyPlan = {
      ...plan,
      routeMapImageDataUrl: undefined,
      rainyRouteMapImageDataUrl: undefined,
    };
    window.localStorage.setItem(key, JSON.stringify(slim));
  } catch {
    // 忽略本地存储空间不足或隐私模式限制
  }
}

type ParkMapZoneItem = {
  title: string;
  category: string;
  indoorOutdoor: '室内' | '户外' | '半室内';
  capacity: string;
  durationHint: string;
  seasonHint: string;
  adjacentZones: string;
  tags: string;
  content: string;
  x?: number;
  y?: number;
  selected?: boolean;
};

type ParkMapData = {
  mapName: string;
  imageDataUrl: string;
  overallLayoutSummary: string;
  walkingRoutes: string[];
  zones: ParkMapZoneItem[];
  roadEdges?: ParkMapRoadEdge[];
  updatedAt?: string;
  updatedBy?: string;
};

type SocialPlatform = 'xiaohongshu' | 'douyin';

const SCOPE_META: Record<
  KnowledgeScope,
  {
    label: string;
    shortLabel: string;
    badge: string;
    desc: string;
    colorClass: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  park_resource: {
    label: '园区实景与设施（内部落地约束）',
    shortLabel: '园区实景设施',
    badge: '物理落地硬约束',
    desc: '录入园区现有田块、工坊、餐厅、营地、设备与承载人数，AI 仅在园区实际具备的条件下设计活动。',
    colorClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    icon: Trees,
  },
  internal_case: {
    label: '内部案例与经验（内部可学习库）',
    shortLabel: '内部案例经验',
    badge: '优先复用沉淀',
    desc: '沉淀本园执行过的线路、踩坑复盘与带队经验，AI 会优先学习并复用这些成熟动线。',
    colorClass: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: FolderCheck,
  },
  external_reference: {
    label: '外部借鉴知识库（严格隔离区）',
    shortLabel: '外部借鉴库',
    badge: '仅作创意启发',
    desc: '导入他人优秀案例与外部方法论，与内部严格隔离；AI 借鉴其形式但强制改造为我园可落地的方案。',
    colorClass: 'bg-sky-50 text-sky-800 border-sky-200',
    icon: Globe2,
  },
  cost_pricing: {
    label: '成本与报价知识库（定价参考）',
    shortLabel: '成本报价知识',
    badge: '随时喂养报价口径',
    desc: '随时录入人工、门票、餐饮、物料单价与对外报价/毛利标准，AI 生成方案与测算成本时自动引用。',
    colorClass: 'bg-violet-50 text-violet-800 border-violet-200',
    icon: Coins,
  },
};

export function AiPlannerWorkspace({ compactHeader = false }: { compactHeader?: boolean }) {
  const [authStatus, setAuthStatus] = useState<'loading' | 'authenticated' | 'unauthenticated'>(
    'loading'
  );
  const [currentUser, setCurrentUser] = useState<{ email: string; displayName: string } | null>(
    null
  );
  const [googleClientId, setGoogleClientId] = useState<string | null>(null);
  const ownerKey = normalizeLocalOwnerKey(currentUser?.email);

  const [mainTab, setMainTab] = useState<MainTab>('planner');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // 知识库状态
  const [activeScope, setActiveScope] = useState<KnowledgeScope>('park_resource');
  const [knowledgeItems, setKnowledgeItems] = useState<KnowledgeEntry[]>([]);
  const [counts, setCounts] = useState({
    park_resource: 0,
    internal_case: 0,
    external_reference: 0,
    cost_pricing: 0,
    total: 0,
  });
  const [canEdit, setCanEdit] = useState(false);
  const [knowledgeLoading, setKnowledgeLoading] = useState(true);
  const [knowledgeQuery, setKnowledgeQuery] = useState('');
  const [syncingSchemes, setSyncingSchemes] = useState(false);
  const [parsingDocFile, setParsingDocFile] = useState(false);
  const [expandedEntryIds, setExpandedEntryIds] = useState<Record<string, boolean>>({});

  // 知识库编辑弹窗
  const [editingEntry, setEditingEntry] = useState<Partial<KnowledgeEntry> | null>(null);
  const [isNewEntry, setIsNewEntry] = useState(false);
  const [savingEntry, setSavingEntry] = useState(false);

  // 社媒一键导入弹窗（支持小红书 / 抖音）
  const [showSocialModal, setShowSocialModal] = useState(false);
  const [socialPlatform, setSocialPlatform] = useState<SocialPlatform>('xiaohongshu');
  const [socialInput, setSocialInput] = useState('');
  const [socialParsing, setSocialParsing] = useState(false);
  const [socialScreenshotParsing, setSocialScreenshotParsing] = useState(false);
  const [socialRefining, setSocialRefining] = useState(false);
  const [socialNotice, setSocialNotice] = useState<{ type: 'info' | 'warn' | 'error'; text: string } | null>(null);
  const [socialDraft, setSocialDraft] = useState<{
    title: string;
    category: string;
    tags: string;
    content: string;
    images?: string[];
    sourceName: string;
    sourceUrl?: string;
  } | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  // 园区地图识别与分区管理状态
  const [parkMap, setParkMap] = useState<ParkMapData | null>(null);
  const [showParkMapModal, setShowParkMapModal] = useState(false);
  const [parkMapInitialTab, setParkMapInitialTab] = useState<'pins' | 'roads'>('pins');
  const [mapDraft, setMapDraft] = useState<ParkMapData>({
    mapName: '苏州江南农耕文化园平面图',
    imageDataUrl: '',
    overallLayoutSummary: '',
    walkingRoutes: [],
    zones: [],
  });
  const [mapRecognizing, setMapRecognizing] = useState(false);
  const [mapLoadingFile, setMapLoadingFile] = useState(false);
  const [mapPdfTextHint, setMapPdfTextHint] = useState('');
  const [mapSaving, setMapSaving] = useState(false);
  const [mapNotice, setMapNotice] = useState<{ type: 'info' | 'warn' | 'error'; text: string } | null>(null);

  // AI 突发需求表单（默认保持空白待输入，支持粘贴文本自动识别填充）
  const [demand, setDemand] = useState<DemandFormState>(EMPTY_DEMAND_FORM);
  const demandPromptRef = useRef(demand.prompt);
  demandPromptRef.current = demand.prompt;
  const [savedKeywords, setSavedKeywords] = useState<string[]>(DEFAULT_SAVED_KEYWORDS);
  const [keywordInput, setKeywordInput] = useState('');
  const keywordFileInputRef = useRef<HTMLInputElement | null>(null);
  const manualFieldsRef = useRef<Record<string, boolean>>({});
  const [autoMatchedLabels, setAutoMatchedLabels] = useState<string[]>([]);
  const [extractingFields, setExtractingFields] = useState(false);
  const [extractMode, setExtractMode] = useState<'heuristic' | 'ai' | null>(null);
  const extractTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const extractAbortRef = useRef<AbortController | null>(null);
  const extractSeqRef = useRef(0);
  const [generating, setGenerating] = useState(false);
  const [currentPlan, setCurrentPlan] = useState<OfficialStudyPlan | null>(null);
  const [planVariant, setPlanVariant] = useState<PlanExportVariant>('client');
  const [previewMode, setPreviewMode] = useState<'structured' | 'official' | 'field'>('structured');
  const [routeLayer, setRouteLayer] = useState<'sunny' | 'rainy'>('sunny');
  const [compactMapLabels, setCompactMapLabels] = useState(false);
  const [officialMapPreviewUrl, setOfficialMapPreviewUrl] = useState<string>('');
  const [officialRainyMapPreviewUrl, setOfficialRainyMapPreviewUrl] = useState<string>('');
  const [exportingDoc, setExportingDoc] = useState(false);
  const [generatingPoster, setGeneratingPoster] = useState(false);
  const [posterPreviewUrl, setPosterPreviewUrl] = useState<string>('');
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [scheduleDate, setScheduleDate] = useState<string>(() =>
    new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  );
  const [scheduleStartTime, setScheduleStartTime] = useState<string>('09:00');
  const [schedulePlace, setSchedulePlace] = useState<string>('');
  const [scheduleNote, setScheduleNote] = useState<string>('');
  const [scheduleConflicts, setScheduleConflicts] = useState<string[]>([]);
  const [checkingScheduleConflicts, setCheckingScheduleConflicts] = useState(false);
  const [pushingSchedule, setPushingSchedule] = useState(false);
  const [checkedMaterials, setCheckedMaterials] = useState<Record<string, boolean>>({});
  const [editingSchedule, setEditingSchedule] = useState(false);
  const [scheduleDraft, setScheduleDraft] = useState<PlanScheduleStep[]>([]);
  const [titleDraft, setTitleDraft] = useState('');
  const [routeDirty, setRouteDirty] = useState(false);
  const [savingRoute, setSavingRoute] = useState(false);
  const [routeLastSavedAt, setRouteLastSavedAt] = useState<string>('');
  const routeAutoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [routeTemplates, setRouteTemplates] = useState<ParkRouteTemplate[]>([]);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [savingRoadEdges, setSavingRoadEdges] = useState(false);
  const [aiReady, setAiReady] = useState(false);
  const [warehouseMaterials, setWarehouseMaterials] = useState<WarehouseMaterialLite[]>([]);
  const [showInternalPicker, setShowInternalPicker] = useState(false);
  const [internalSearch, setInternalSearch] = useState('');
  const [showExternalPicker, setShowExternalPicker] = useState(false);
  const [externalSearch, setExternalSearch] = useState('');
  const [showMaterialPicker, setShowMaterialPicker] = useState(false);
  const [materialFilter, setMaterialFilter] = useState<'all' | 'craft' | 'food'>('all');
  const [materialSearch, setMaterialSearch] = useState('');

  // 历史档案
  const [historyPlans, setHistoryPlans] = useState<SavedPlanRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const handleUnauthorized = useCallback(() => {
    setAuthStatus('unauthenticated');
    setCurrentUser(null);
    setCanEdit(false);
    setKnowledgeItems([]);
    setCounts({
      park_resource: 0,
      internal_case: 0,
      external_reference: 0,
      cost_pricing: 0,
      total: 0,
    });
    setHistoryPlans([]);
    setParkMap(null);
    setRouteTemplates([]);
    setCurrentPlan(null);
  }, []);

  const checkAuthSession = useCallback(async () => {
    setAuthStatus('loading');
    try {
      const res = await fetch('/api/account', { cache: 'no-store' });
      const data = (await res.json()) as {
        clientId?: string | null;
        user?: { email?: string; displayName?: string } | null;
      };
      if (typeof data?.clientId === 'string' && data.clientId) {
        setGoogleClientId(data.clientId);
      }
      if (res.ok && data?.user?.email) {
        setCurrentUser({
          email: normalizeLocalOwnerKey(data.user.email),
          displayName: data.user.displayName || data.user.email,
        });
        setCanEdit(true);
        setAuthStatus('authenticated');
      } else {
        handleUnauthorized();
      }
    } catch {
      handleUnauthorized();
    }
  }, [handleUnauthorized]);

  useEffect(() => {
    void checkAuthSession();
  }, [checkAuthSession]);

  const loadKnowledge = useCallback(async () => {
    if (authStatus !== 'authenticated' || !ownerKey) return;
    setKnowledgeLoading(true);
    try {
      const qs = new URLSearchParams();
      if (knowledgeQuery.trim()) qs.set('q', knowledgeQuery.trim());
      const res = await fetch(`/api/ai-knowledge?${qs.toString()}`, { cache: 'no-store' });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        items?: KnowledgeEntry[];
        counts?: typeof counts;
        canEdit?: boolean;
        error?: string;
      };
      if (res.ok) {
        setKnowledgeItems(data.items || []);
        if (data.counts) setCounts(data.counts);
        setCanEdit(Boolean(data.canEdit));
      }
    } finally {
      setKnowledgeLoading(false);
    }
  }, [authStatus, ownerKey, knowledgeQuery, handleUnauthorized]);

  const loadPlannerHistory = useCallback(async () => {
    if (authStatus !== 'authenticated' || !ownerKey) return;
    setHistoryLoading(true);
    try {
      const res = await fetch('/api/ai-planner', { cache: 'no-store' });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        aiReady?: boolean;
        canEdit?: boolean;
        plans?: SavedPlanRecord[];
        customKeywords?: string[] | null;
        warehouseMaterials?: WarehouseMaterialLite[];
      };
      if (res.ok) {
        setAiReady(Boolean(data.aiReady));
        setCanEdit(Boolean(data.canEdit));
        setHistoryPlans(data.plans || []);
        if (Array.isArray(data.customKeywords)) {
          setSavedKeywords(data.customKeywords);
          saveLocalCustomKeywords(data.customKeywords, ownerKey);
        }
        if (Array.isArray(data.warehouseMaterials)) {
          setWarehouseMaterials(data.warehouseMaterials);
        }
      }
    } finally {
      setHistoryLoading(false);
    }
  }, [authStatus, ownerKey, handleUnauthorized]);

  const loadParkMap = useCallback(async () => {
    if (authStatus !== 'authenticated' || !ownerKey) return;
    try {
      const res = await fetch('/api/ai-knowledge/park-map', { cache: 'no-store' });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = (await res.json()) as { parkMap?: ParkMapData | null };
      if (res.ok && data.parkMap) {
        setParkMap(data.parkMap);
      } else if (res.ok) {
        setParkMap(null);
      }
    } catch {
      // ignore
    }
  }, [authStatus, ownerKey, handleUnauthorized]);

  const loadRouteTemplates = useCallback(async () => {
    if (authStatus !== 'authenticated' || !ownerKey) return;
    const localFallback = readLocalRouteTemplates(ownerKey);
    if (localFallback.length > 0) {
      setRouteTemplates(localFallback);
    }
    try {
      const res = await fetch('/api/ai-knowledge/route-templates', { cache: 'no-store' });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        templates?: ParkRouteTemplate[];
      };
      if (res.ok && Array.isArray(data.templates)) {
        setRouteTemplates(data.templates);
        saveLocalRouteTemplates(data.templates, ownerKey);
      }
    } catch {
      // 保留当前账号的本地缓存模板
    }
  }, [authStatus, ownerKey, handleUnauthorized]);

  useEffect(() => {
    if (authStatus !== 'authenticated' || !ownerKey) return;
    void loadKnowledge();
    void loadPlannerHistory();
    void loadParkMap();
    void loadRouteTemplates();
  }, [authStatus, ownerKey, loadKnowledge, loadPlannerHistory, loadParkMap, loadRouteTemplates]);

  // 接收浏览器「小红书研学剪藏插件」一键传回的图文数据
  useEffect(() => {
    const handleClipperMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data as {
        type?: string;
        payload?: {
          title?: string;
          author?: string;
          rawText?: string;
          sourceUrl?: string;
          images?: string[];
        };
      } | null;
      if (!msg || msg.type !== 'YANXUE_XHS_CLIP_PAYLOAD' || !msg.payload) return;

      const p = msg.payload;
      const images = Array.isArray(p.images) ? p.images.slice(0, 6) : [];
      setMainTab('knowledge');
      setActiveScope('external_reference');
      setSocialPlatform('xiaohongshu');
      setSocialInput(p.sourceUrl || p.title || '');
      setShowSocialModal(true);
      setSocialDraft({
        title: (p.title || '小红书剪藏研学笔记').slice(0, 100),
        category: '小红书研学灵感',
        tags: '小红书,外部灵感',
        content: [
          p.author ? `作者/机构：${p.author}` : '',
          p.rawText || '',
          p.sourceUrl ? `\n原小红书链接：${p.sourceUrl}` : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
        images,
        sourceName: p.author
          ? `小红书 @${p.author}${p.sourceUrl ? `｜${p.sourceUrl}` : ''}`
          : p.sourceUrl
          ? `小红书剪藏｜${p.sourceUrl}`
          : '小红书图文剪藏',
        sourceUrl: p.sourceUrl,
      });
      setSocialRefining(true);
      setSocialNotice({
        type: 'info',
        text: `已收到剪藏图文（${images.length} 张配图），正在联动 AI 提炼课程与物料细节…`,
      });

      try {
        const res = await fetch('/api/ai-knowledge/import-xhs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'analyze_clip',
            title: p.title || '',
            author: p.author || '',
            rawText: p.rawText || '',
            sourceUrl: p.sourceUrl || '',
            images,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          notice?: string;
          draft?: {
            title: string;
            category?: string;
            tags: string;
            content: string;
            images?: string[];
            sourceName: string;
            sourceUrl?: string;
          };
          error?: string;
        };
        if (res.ok && data.draft) {
          setSocialDraft({
            title: data.draft.title,
            category: data.draft.category || '小红书研学灵感',
            tags: data.draft.tags,
            content: data.draft.content,
            images: data.draft.images ?? images,
            sourceName: data.draft.sourceName,
            sourceUrl: data.draft.sourceUrl || p.sourceUrl,
          });
          setSocialNotice({
            type: 'info',
            text: data.notice || '已完成图文解析，请核对后存入外部学习库。',
          });
        } else if (data.error) {
          setSocialNotice({ type: 'warn', text: data.error });
        }
      } catch {
        setSocialNotice({
          type: 'warn',
          text: '已收到图文剪藏内容（AI 自动提炼超时，可直接查看或点击「AI 提炼课程结构」重试）。',
        });
      } finally {
        setSocialRefining(false);
      }
    };

    window.addEventListener('message', handleClipperMessage);
    return () => window.removeEventListener('message', handleClipperMessage);
  }, []);

  useEffect(() => {
    return () => {
      if (extractTimerRef.current) clearTimeout(extractTimerRef.current);
      extractAbortRef.current?.abort();
    };
  }, []);

  const markManualField = (field: string) => {
    manualFieldsRef.current = { ...manualFieldsRef.current, [field]: true };
  };

  const clearManualFields = () => {
    manualFieldsRef.current = {};
  };

  const resourceMatch = useMemo(
    () =>
      matchResourcesForDemand(
        {
          prompt: demand.prompt,
          audience: demand.audience,
          specialConstraints: demand.specialConstraints,
          suggestedTitle: demand.suggestedTitle,
          customKeywords: demand.customKeywords,
        },
        knowledgeItems,
        warehouseMaterials
      ),
    [
      demand.prompt,
      demand.audience,
      demand.specialConstraints,
      demand.suggestedTitle,
      demand.customKeywords,
      knowledgeItems,
      warehouseMaterials,
    ]
  );

  const applyExtractedFields = (
    nextPrompt: string,
    extracted: ExtractedDemandFields,
    manual: Record<string, boolean>,
    mode: 'heuristic' | 'ai',
    updatePrompt = true
  ) => {
    const labels: string[] = [];
    if (extracted.audience) labels.push('受众群体');
    if (extracted.peopleCount !== undefined) labels.push('参与人数');
    if (extracted.durationHours !== undefined) labels.push('活动时长');
    if (extracted.startTime) labels.push('开始时间');
    if (extracted.seasonOrDate) labels.push('季节/日期');
    if (extracted.specialConstraints) labels.push('特殊要求');
    setAutoMatchedLabels(labels);
    setExtractMode(labels.length > 0 ? mode : null);

    setDemand((prev) => {
      const nextAudience = manual.audience ? prev.audience : (extracted.audience ?? '');
      const nextConstraints = manual.specialConstraints
        ? prev.specialConstraints
        : (extracted.specialConstraints ?? '');
      const nextSuggestedTitle =
        mode === 'ai'
          ? (extracted.suggestedTitle ?? '')
          : extracted.suggestedTitle || (updatePrompt ? '' : prev.suggestedTitle);

      const matched = matchResourcesForDemand(
        {
          prompt: nextPrompt,
          audience: nextAudience,
          specialConstraints: nextConstraints,
          suggestedTitle: nextSuggestedTitle,
          customKeywords: prev.customKeywords,
        },
        knowledgeItems,
        warehouseMaterials
      );

      return {
        ...prev,
        ...(updatePrompt ? { prompt: nextPrompt } : {}),
        audience: nextAudience,
        audienceProfile: manual.audienceProfile
          ? prev.audienceProfile
          : inferAudienceProfile(nextAudience, nextPrompt) || prev.audienceProfile,
        peopleCount: manual.peopleCount
          ? prev.peopleCount
          : extracted.peopleCount !== undefined
          ? String(extracted.peopleCount)
          : '',
        durationHours: manual.durationHours
          ? prev.durationHours
          : extracted.durationHours !== undefined
          ? String(extracted.durationHours)
          : '',
        startTime: manual.startTime ? prev.startTime : (extracted.startTime ?? ''),
        seasonOrDate: manual.seasonOrDate ? prev.seasonOrDate : (extracted.seasonOrDate ?? ''),
        specialConstraints: nextConstraints,
        suggestedTitle: nextSuggestedTitle,
        selectedInternalCaseIds: manual.internalCases
          ? prev.selectedInternalCaseIds
          : matched.recommendedInternalIds,
        selectedExternalRefIds: manual.externalRefs
          ? prev.selectedExternalRefIds
          : matched.recommendedExternalIds,
        selectedWarehouseMaterials: manual.warehouseMaterials
          ? prev.selectedWarehouseMaterials
          : matched.recommendedMaterialNames,
      };
    });
  };

  const applyAutoExtractFromPrompt = (
    nextPrompt: string,
    overrideManual?: Record<string, boolean>
  ) => {
    const manual = overrideManual ?? manualFieldsRef.current;
    if (!nextPrompt.trim()) {
      if (extractTimerRef.current) clearTimeout(extractTimerRef.current);
      extractAbortRef.current?.abort();
      extractSeqRef.current += 1;
      setDemand((prev) => ({
        ...EMPTY_DEMAND_FORM,
        useExternalReference: prev.useExternalReference,
        useWarehouseMaterials: prev.useWarehouseMaterials,
        selectedWarehouseMaterials: prev.selectedWarehouseMaterials,
      }));
      clearManualFields();
      setAutoMatchedLabels([]);
      setExtractMode(null);
      setExtractingFields(false);
      return;
    }

    const extracted = extractDemandFieldsFromText(nextPrompt);
    applyExtractedFields(nextPrompt, extracted, manual, 'heuristic', true);
  };

  const triggerAiExtract = (promptText: string, immediate = false) => {
    if (extractTimerRef.current) {
      clearTimeout(extractTimerRef.current);
      extractTimerRef.current = null;
    }
    extractAbortRef.current?.abort();

    const trimmed = promptText.trim();
    if (!aiReady || trimmed.length < 8) {
      setExtractingFields(false);
      return;
    }

    const runExtract = async () => {
      const seq = ++extractSeqRef.current;
      const controller = new AbortController();
      extractAbortRef.current = controller;
      setExtractingFields(true);
      try {
        const res = await fetch('/api/ai-planner', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'extract_demand', prompt: promptText }),
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          fields?: ExtractedDemandFields;
          mode?: 'heuristic' | 'ai';
        };
        if (seq !== extractSeqRef.current || !data.ok || !data.fields) return;
        applyExtractedFields(
          promptText,
          data.fields,
          manualFieldsRef.current,
          data.mode || 'ai',
          false
        );
      } catch {
        // 忽略取消或网络超时，保留本地实时识别结果
      } finally {
        if (seq === extractSeqRef.current) {
          setExtractingFields(false);
        }
      }
    };

    if (immediate) {
      void runExtract();
    } else {
      extractTimerRef.current = setTimeout(() => {
        extractTimerRef.current = null;
        void runExtract();
      }, 600);
    }
  };

  const handleAppendVoiceTranscript = (
    chunk: string,
    options?: { triggerAi?: boolean }
  ) => {
    const cleanChunk = chunk.trim();
    const currentPrompt = demandPromptRef.current;

    if (!cleanChunk) {
      if (options?.triggerAi && currentPrompt.trim()) {
        triggerAiExtract(currentPrompt, true);
      }
      return;
    }

    const base = currentPrompt.trim();
    if (!base) {
      clearManualFields();
    }
    const separator = base
      ? /[，。！？；,.!?;\n]$/.test(base)
        ? '\n'
        : '，'
      : '';
    const nextPrompt = base ? `${base}${separator}${cleanChunk}` : cleanChunk;
    demandPromptRef.current = nextPrompt;

    applyAutoExtractFromPrompt(nextPrompt, manualFieldsRef.current);
    if (options?.triggerAi !== false) {
      triggerAiExtract(nextPrompt, true);
    }
  };

  const handleResetDemand = () => {
    if (extractTimerRef.current) {
      clearTimeout(extractTimerRef.current);
      extractTimerRef.current = null;
    }
    extractAbortRef.current?.abort();
    extractSeqRef.current += 1;
    setDemand((prev) => ({
      ...EMPTY_DEMAND_FORM,
      useExternalReference: prev.useExternalReference,
      useWarehouseMaterials: prev.useWarehouseMaterials,
    }));
    clearManualFields();
    setAutoMatchedLabels([]);
    setExtractMode(null);
    setExtractingFields(false);
  };

  const handleGeneratePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    setFeedback(null);
    try {
      const payload = {
        prompt: demand.prompt,
        audience: demand.audience.trim(),
        peopleCount: demand.peopleCount ? Number(demand.peopleCount) : undefined,
        durationHours: demand.durationHours ? Number(demand.durationHours) : undefined,
        startTime: demand.startTime.trim(),
        seasonOrDate: demand.seasonOrDate.trim(),
        specialConstraints: demand.specialConstraints.trim(),
        suggestedTitle: demand.suggestedTitle.trim() || undefined,
        audienceProfile: demand.audienceProfile || undefined,
        planDirections: demand.planDirections,
        customKeywords: demand.customKeywords,
        useExternalReference: demand.useExternalReference,
        useWarehouseMaterials: demand.useWarehouseMaterials,
        selectedInternalCaseIds: demand.selectedInternalCaseIds,
        selectedExternalRefIds: demand.selectedExternalRefIds,
        selectedWarehouseMaterials: demand.selectedWarehouseMaterials,
      };
      const res = await fetch('/api/ai-planner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        plan?: OfficialStudyPlan;
        saved?: boolean;
        error?: string;
      };
      if (!res.ok || !data.plan) {
        setFeedback({ type: 'error', text: data.error || '生成方案失败，请重试' });
        return;
      }
      const generatedPlan: OfficialStudyPlan = {
        ...data.plan,
        mapRouteMarkers: parkMap?.imageDataUrl
          ? buildInitialMapMarkersFromPlan(data.plan, parkMap)
          : data.plan.mapRouteMarkers,
      };
      setCurrentPlan(generatedPlan);
      setEditingSchedule(false);
      setRouteLayer('sunny');
      setCheckedMaterials({});
      setRouteDirty(false);
      savePlanToLocalDraft(generatedPlan, ownerKey);
      if (data.saved) {
        setRouteLastSavedAt(new Date().toTimeString().slice(0, 8));
      }
      setFeedback({
        type: 'success',
        text: data.saved
          ? '已根据园区实景与知识库生成可落地方案，并已自动归档至历史记录！'
          : '已生成可落地方案（登录后可自动保存至历史档案）。',
      });
      if (data.saved) void loadPlannerHistory();
    } catch {
      setFeedback({ type: 'error', text: '网络请求失败，请稍后重试' });
    } finally {
      setGenerating(false);
    }
  };

  // 若园区地图在方案加载后才到达，自动补全点位标注
  useEffect(() => {
    if (!currentPlan || !parkMap?.imageDataUrl) return;
    if (currentPlan.mapRouteMarkers && currentPlan.mapRouteMarkers.length > 0) return;
    setCurrentPlan((prev) =>
      prev
        ? {
            ...prev,
            mapRouteMarkers: buildInitialMapMarkersFromPlan(prev, parkMap),
          }
        : prev
    );
  }, [currentPlan, parkMap]);

  // 进入 A4 公文预览或现场带队视图时实时合成晴天主线与雨天室内线标注附图
  useEffect(() => {
    let cancelled = false;
    if (
      (previewMode !== 'official' && previewMode !== 'field') ||
      !currentPlan ||
      !parkMap?.imageDataUrl
    ) {
      setOfficialMapPreviewUrl('');
      setOfficialRainyMapPreviewUrl('');
      return;
    }

    const sunnyMarkers =
      currentPlan.mapRouteMarkers && currentPlan.mapRouteMarkers.length > 0
        ? currentPlan.mapRouteMarkers
        : buildInitialMapMarkersFromPlan(currentPlan, parkMap);

    const rainyMarkers =
      currentPlan.rainyMapRouteMarkers && currentPlan.rainyMapRouteMarkers.length > 0
        ? currentPlan.rainyMapRouteMarkers
        : previewMode === 'field' && routeLayer === 'rainy'
          ? buildInitialRainyMarkersFromPlan(currentPlan, parkMap)
          : [];

    const renderTasks: Promise<void>[] = [];

    if (sunnyMarkers.length > 0) {
      renderTasks.push(
        renderAnnotatedMapToDataUrl(
          parkMap.imageDataUrl,
          sunnyMarkers,
          currentPlan.docTitle,
          currentPlan.mapRouteStyle ?? 'polyline',
          { compactLabels: compactMapLabels }
        )
          .then((url) => {
            if (!cancelled) setOfficialMapPreviewUrl(url);
          })
          .catch(() => {
            if (!cancelled) setOfficialMapPreviewUrl('');
          })
      );
    } else {
      setOfficialMapPreviewUrl('');
    }

    if (rainyMarkers.length > 0) {
      renderTasks.push(
        renderAnnotatedMapToDataUrl(
          parkMap.imageDataUrl,
          rainyMarkers,
          `${currentPlan.docTitle}（雨天室内备选线）`,
          currentPlan.rainyMapRouteStyle ?? currentPlan.mapRouteStyle ?? 'polyline',
          { compactLabels: compactMapLabels }
        )
          .then((url) => {
            if (!cancelled) setOfficialRainyMapPreviewUrl(url);
          })
          .catch(() => {
            if (!cancelled) setOfficialRainyMapPreviewUrl('');
          })
      );
    } else {
      setOfficialRainyMapPreviewUrl('');
    }

    void Promise.all(renderTasks);
    return () => {
      cancelled = true;
    };
  }, [previewMode, currentPlan, parkMap, routeLayer, compactMapLabels]);

  const preparePlanWithRouteMap = async (plan: OfficialStudyPlan): Promise<OfficialStudyPlan> => {
    if (!parkMap?.imageDataUrl) return plan;
    const sunnyMarkers =
      plan.mapRouteMarkers && plan.mapRouteMarkers.length > 0
        ? plan.mapRouteMarkers
        : buildInitialMapMarkersFromPlan(plan, parkMap);
    const rainyMarkers =
      plan.rainyMapRouteMarkers && plan.rainyMapRouteMarkers.length > 0
        ? plan.rainyMapRouteMarkers
        : [];

    try {
      const [routeMapImageDataUrl, rainyRouteMapImageDataUrl] = await Promise.all([
        sunnyMarkers.length > 0
          ? renderAnnotatedMapToDataUrl(
              parkMap.imageDataUrl,
              sunnyMarkers,
              plan.docTitle,
              plan.mapRouteStyle ?? 'polyline',
              { compactLabels: compactMapLabels }
            )
          : Promise.resolve(undefined),
        rainyMarkers.length > 0
          ? renderAnnotatedMapToDataUrl(
              parkMap.imageDataUrl,
              rainyMarkers,
              `${plan.docTitle}（雨天室内备选线）`,
              plan.rainyMapRouteStyle ?? plan.mapRouteStyle ?? 'polyline',
              { compactLabels: compactMapLabels }
            )
          : Promise.resolve(undefined),
      ]);
      return {
        ...plan,
        mapRouteMarkers: sunnyMarkers.length > 0 ? sunnyMarkers : plan.mapRouteMarkers,
        ...(routeMapImageDataUrl ? { routeMapImageDataUrl } : {}),
        ...(rainyRouteMapImageDataUrl ? { rainyRouteMapImageDataUrl } : {}),
      };
    } catch {
      return plan;
    }
  };

  const handleExportWord = async (plan: OfficialStudyPlan, variant: PlanExportVariant) => {
    setExportingDoc(true);
    try {
      const ready = await preparePlanWithRouteMap(plan);
      downloadOfficialWordDoc(ready, variant);
    } finally {
      setExportingDoc(false);
    }
  };

  const handlePrintPlan = async (plan: OfficialStudyPlan, variant: PlanExportVariant) => {
    setExportingDoc(true);
    try {
      const ready = await preparePlanWithRouteMap(plan);
      printOfficialDoc(ready, variant);
    } finally {
      setExportingDoc(false);
    }
  };

  // 登录成功后，仅从当前账号隔离的本地缓存恢复最近一次编辑的方案与常用关键词库
  useEffect(() => {
    if (typeof window === 'undefined' || authStatus !== 'authenticated' || !ownerKey) return;
    setSavedKeywords(readLocalCustomKeywords(ownerKey));
    const draft = readPlanFromLocalDraft(ownerKey);
    if (draft) {
      setCurrentPlan((prev) => prev ?? draft);
    }
  }, [authStatus, ownerKey]);

  const syncCustomKeywordsToServer = useCallback(
    async (keywords: string[]) => {
      if (authStatus !== 'authenticated' || !ownerKey) return;
      try {
        await fetch('/api/ai-planner', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'save_custom_keywords',
            keywords,
          }),
        });
      } catch {
        // 本地缓存已保存，忽略网络同步瞬断
      }
    },
    [authStatus, ownerKey]
  );

  const handleImportKeywordsText = useCallback(
    (rawText: string) => {
      if (!ownerKey) return;
      const parsed = parseImportedKeywords(rawText);
      if (parsed.length === 0) return;

      setSavedKeywords((prev) => {
        const merged = [...prev];
        for (const kw of parsed) {
          if (!merged.some((item) => item.toLowerCase() === kw.toLowerCase())) {
            merged.push(kw);
          }
        }
        const trimmed = merged.slice(0, 50);
        saveLocalCustomKeywords(trimmed, ownerKey);
        void syncCustomKeywordsToServer(trimmed);
        return trimmed;
      });

      setDemand((prev) => {
        const nextSelected = [...prev.customKeywords];
        for (const kw of parsed) {
          if (!nextSelected.some((item) => item.toLowerCase() === kw.toLowerCase())) {
            nextSelected.push(kw);
          }
        }
        return { ...prev, customKeywords: nextSelected.slice(0, 30) };
      });
      setKeywordInput('');
      setFeedback({
        type: 'success',
        text: `已导入并勾选 ${parsed.length} 个关键词：${parsed.slice(0, 5).join('、')}${parsed.length > 5 ? '…' : ''}`,
      });
    },
    [ownerKey, syncCustomKeywordsToServer]
  );

  const handleImportKeywordsFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      handleImportKeywordsText(text);
    } catch {
      setFeedback({ type: 'error', text: '读取关键词文件失败，请确认是 UTF-8 编码的 txt/csv 文件' });
    }
  };

  const handleRemoveSavedKeyword = (kw: string) => {
    if (!ownerKey) return;
    setSavedKeywords((prev) => {
      const next = prev.filter((item) => item !== kw);
      saveLocalCustomKeywords(next, ownerKey);
      void syncCustomKeywordsToServer(next);
      return next;
    });
    setDemand((prev) => ({
      ...prev,
      customKeywords: prev.customKeywords.filter((item) => item !== kw),
    }));
  };

  const handleSavePlanRoute = useCallback(
    async (planToSave: OfficialStudyPlan | null, silent = false) => {
      if (!planToSave || !ownerKey) return;
      savePlanToLocalDraft(planToSave, ownerKey);

      if (!canEdit) {
        setRouteDirty(false);
        setRouteLastSavedAt(new Date().toTimeString().slice(0, 8));
        if (!silent) {
          setFeedback({
            type: 'error',
            text: '当前登录态失效，请重新登录后再保存。',
          });
        }
        return;
      }

      setSavingRoute(true);
      try {
        const res = await fetch('/api/ai-planner', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: planToSave.id,
            plan: {
              ...planToSave,
              routeMapImageDataUrl: undefined,
              rainyRouteMapImageDataUrl: undefined,
            },
            mapRouteMarkers: planToSave.mapRouteMarkers,
            mapRouteStyle: planToSave.mapRouteStyle ?? 'polyline',
            rainyMapRouteMarkers: planToSave.rainyMapRouteMarkers,
            rainyMapRouteStyle: planToSave.rainyMapRouteStyle,
          }),
        });
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        const data = (await res.json()) as {
          ok?: boolean;
          id?: string;
          updatedAt?: string;
          plan?: OfficialStudyPlan;
          error?: string;
        };
        if (!res.ok || !data.ok) {
          if (!silent) {
            setFeedback({ type: 'error', text: data.error || '保存路线失败' });
          }
          return;
        }
        const savedId = data.id || planToSave.id || '';
        const savedPlan = data.plan || { ...planToSave, id: savedId };
        const savedAtLabel = new Date().toTimeString().slice(0, 8);
        setCurrentPlan((prev) =>
          prev ? { ...prev, id: savedId, mapRouteMarkers: savedPlan.mapRouteMarkers, mapRouteStyle: savedPlan.mapRouteStyle } : prev
        );
        savePlanToLocalDraft(savedPlan, ownerKey);
        setRouteDirty(false);
        setRouteLastSavedAt(savedAtLabel);

        setHistoryPlans((prev) => {
          const exists = prev.some((item) => item.id === savedId);
          if (exists) {
            return prev.map((item) =>
              item.id === savedId
                ? {
                    ...item,
                    title: savedPlan.docTitle || item.title,
                    plan: savedPlan,
                    updatedAt: data.updatedAt || new Date().toISOString(),
                  }
                : item
            );
          }
          return [
            {
              id: savedId,
              title: savedPlan.docTitle,
              demand: null,
              plan: savedPlan,
              generationMode: savedPlan.generationMode || 'smart_engine',
              createdBy: '',
              createdAt: data.updatedAt || new Date().toISOString(),
              updatedAt: data.updatedAt || new Date().toISOString(),
            },
            ...prev,
          ];
        });

        if (!silent) {
          setFeedback({
            type: 'success',
            text: '路线点位与折线已保存至历史档案，随时可在「历史生成档案」查看或再次编辑！',
          });
        }
      } catch {
        if (!silent) {
          setFeedback({ type: 'error', text: '保存路线时网络异常，已暂存本地草稿' });
        }
      } finally {
        setSavingRoute(false);
      }
    },
    [canEdit, ownerKey, handleUnauthorized]
  );

  // 调整路线后 1.5 秒自动保存至当前操作账号
  useEffect(() => {
    if (!routeDirty || !currentPlan || !ownerKey) return;
    savePlanToLocalDraft(currentPlan, ownerKey);
    if (!canEdit || !currentPlan.id) return;
    if (routeAutoSaveTimerRef.current) {
      clearTimeout(routeAutoSaveTimerRef.current);
    }
    routeAutoSaveTimerRef.current = setTimeout(() => {
      void handleSavePlanRoute(currentPlan, true);
    }, 1500);
    return () => {
      if (routeAutoSaveTimerRef.current) {
        clearTimeout(routeAutoSaveTimerRef.current);
      }
    };
  }, [routeDirty, currentPlan, canEdit, ownerKey, handleSavePlanRoute]);

  const handleSyncMarkersToSchedule = useCallback(() => {
    if (!currentPlan || !ownerKey) return;
    const markers =
      currentPlan.mapRouteMarkers && currentPlan.mapRouteMarkers.length > 0
        ? currentPlan.mapRouteMarkers
        : parkMap?.imageDataUrl
          ? buildInitialMapMarkersFromPlan(currentPlan, parkMap)
          : [];
    if (markers.length === 0) return;

    const nextSchedule = syncScheduleFromMarkers(markers, currentPlan.schedule || []);
    const nextSections = syncPlanSectionsWithSchedule(
      currentPlan.sections || [],
      nextSchedule
    );
    const updatedPlan: OfficialStudyPlan = {
      ...currentPlan,
      mapRouteMarkers: markers,
      schedule: nextSchedule,
      sections: nextSections,
    };
    setCurrentPlan(updatedPlan);
    setEditingSchedule(false);
    setRouteDirty(true);
    savePlanToLocalDraft(updatedPlan, ownerKey);

    if (canEdit) {
      void handleSavePlanRoute(updatedPlan, false);
    }
  }, [currentPlan, parkMap, canEdit, ownerKey, handleSavePlanRoute]);

  const startEditingSchedule = useCallback(() => {
    if (!currentPlan) return;
    setTitleDraft(currentPlan.docTitle || '');
    setScheduleDraft((currentPlan.schedule || []).map((s) => ({ ...s })));
    setEditingSchedule(true);
  }, [currentPlan]);

  const handleSaveEditedSchedule = useCallback(() => {
    if (!currentPlan || !ownerKey) return;
    const cleanedDraft = scheduleDraft
      .map((s) => ({
        timeRange: (s.timeRange || '').trim() || '待定',
        duration: (s.duration || '').trim() || '30分钟',
        activityName: (s.activityName || '').trim() || '研学体验环节',
        location: (s.location || '').trim() || '园区点位',
        goalAndContent: (s.goalAndContent || '').trim() || '开展现场体验与主题研学引导。',
        supportNotes: (s.supportNotes || '').trim() || '导师提前清点人数，做好转场安全提示。',
      }))
      .filter((s) => s.activityName || s.location);

    if (cleanedDraft.length === 0) {
      setFeedback({ type: 'error', text: '请至少保留一个活动环节后再保存' });
      return;
    }

    const updatedPlan = applyEditedScheduleToPlan(
      currentPlan,
      cleanedDraft,
      parkMap,
      { docTitle: titleDraft }
    );
    setCurrentPlan(updatedPlan);
    setEditingSchedule(false);
    setRouteDirty(true);
    savePlanToLocalDraft(updatedPlan, ownerKey);

    if (canEdit) {
      void handleSavePlanRoute(updatedPlan, false);
    }
    setFeedback({
      type: 'success',
      text: '方案修改已保存！Word 公文正文、附件排程表、地图点位与微信长图已全部同步一致。',
    });
  }, [currentPlan, scheduleDraft, titleDraft, parkMap, canEdit, handleSavePlanRoute]);

  const renderTimelineSection = (isStaffView: boolean) => {
    if (!currentPlan) return null;
    const zoneNames = (parkMap?.zones || []).map((z) => z.title).filter(Boolean);

    return (
      <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
            <Clock className="w-4 h-4 text-[#183325]" />
            <span>
              {isStaffView ? '全流程执行时间轴' : '活动实施时间轴与园区落地安排'}（
              {currentPlan.meta.totalDuration}）
            </span>
          </div>

          {!editingSchedule ? (
            <button
              type="button"
              onClick={startEditingSchedule}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold transition-colors"
              title="直接修改方案标题与各环节内容，保存后自动同步更新 Word 正文、排程表与地图点位"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>修改方案（同步 Word）</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditingSchedule(false)}
                className="px-3 py-1.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-600 text-xs font-semibold"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSaveEditedSchedule}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#183325] hover:bg-[#234935] text-white text-xs font-bold shadow-xs"
              >
                <Check className="w-3.5 h-3.5" />
                <span>保存并同步 Word</span>
              </button>
            </div>
          )}
        </div>

        {editingSchedule ? (
          <div className="space-y-3 pt-1">
            <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200 text-xs space-y-1.5">
              <label className="block font-bold text-emerald-950">
                方案 / 公文主标题（修改后同步更新 Word 封面与公文标题）
              </label>
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-emerald-200 bg-white font-bold text-stone-900"
              />
            </div>

            {zoneNames.length > 0 && (
              <datalist id="timeline-zone-datalist">
                {zoneNames.map((name, i) => (
                  <option key={`${name}-${i}`} value={name} />
                ))}
              </datalist>
            )}

            <div className="space-y-2.5">
              {scheduleDraft.map((step, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-xl border border-stone-200 bg-stone-50/70 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#183325] text-white font-mono text-[10px] font-black flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      value={step.timeRange}
                      onChange={(e) =>
                        setScheduleDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, timeRange: e.target.value } : item
                          )
                        )
                      }
                      placeholder="时段 (如 09:30-10:15)"
                      className="w-32 px-2.5 py-1 rounded-lg border border-stone-200 bg-white font-mono text-[11px]"
                    />
                    <input
                      type="text"
                      value={step.duration}
                      onChange={(e) =>
                        setScheduleDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, duration: e.target.value } : item
                          )
                        )
                      }
                      placeholder="时长 (如 45分钟)"
                      className="w-24 px-2.5 py-1 rounded-lg border border-stone-200 bg-white text-[11px]"
                    />
                    <input
                      type="text"
                      list={zoneNames.length > 0 ? 'timeline-zone-datalist' : undefined}
                      value={step.location}
                      onChange={(e) =>
                        setScheduleDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, location: e.target.value } : item
                          )
                        )
                      }
                      placeholder="园区落地场地"
                      className="w-44 px-2.5 py-1 rounded-lg border border-stone-200 bg-white font-semibold text-[11px]"
                    />
                    <input
                      type="text"
                      value={step.activityName}
                      onChange={(e) =>
                        setScheduleDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, activityName: e.target.value } : item
                          )
                        )
                      }
                      placeholder="环节与活动名称"
                      className="flex-1 min-w-[160px] px-2.5 py-1 rounded-lg border border-stone-200 bg-white font-bold text-[11px]"
                    />
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() =>
                          setScheduleDraft((prev) => {
                            if (idx <= 0) return prev;
                            const next = [...prev];
                            [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                            return next;
                          })
                        }
                        className="p-1 text-stone-400 hover:text-stone-800 disabled:opacity-30"
                        title="上移"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === scheduleDraft.length - 1}
                        onClick={() =>
                          setScheduleDraft((prev) => {
                            if (idx >= prev.length - 1) return prev;
                            const next = [...prev];
                            [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                            return next;
                          })
                        }
                        className="p-1 text-stone-400 hover:text-stone-800 disabled:opacity-30"
                        title="下移"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setScheduleDraft((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="p-1 text-stone-400 hover:text-red-600"
                        title="删除该环节"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                      活动内容与教学安排（将同步写入 Word 正文与排程表）
                    </label>
                    <textarea
                      rows={2}
                      value={step.goalAndContent}
                      onChange={(e) =>
                        setScheduleDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, goalAndContent: e.target.value } : item
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white text-xs leading-relaxed"
                    />
                  </div>

                  {isStaffView && (
                    <div>
                      <label className="block text-[11px] font-semibold text-amber-800 mb-1">
                        导师执行与安全保障备注（同步写入执行版 Word）
                      </label>
                      <input
                        type="text"
                        value={step.supportNotes}
                        onChange={(e) =>
                          setScheduleDraft((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, supportNotes: e.target.value } : item
                            )
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-amber-200 bg-white text-xs"
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  setScheduleDraft((prev) => [
                    ...prev,
                    {
                      timeRange: '待定',
                      duration: '30分钟',
                      activityName: `新增环节 ${prev.length + 1}`,
                      location: zoneNames[0] || '园区点位',
                      goalAndContent: '组织开展主题研学观察与动手体验。',
                      supportNotes: '导师提前清点人数，做好转场安全引导。',
                    },
                  ])
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-xs font-bold text-stone-700"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新增环节</span>
              </button>

              <button
                type="button"
                onClick={handleSaveEditedSchedule}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#183325] hover:bg-[#234935] text-white text-xs font-bold shadow-xs"
              >
                <Check className="w-3.5 h-3.5" />
                <span>保存并同步 Word</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-stone-100">
            {currentPlan.schedule.map((step, idx) => (
              <div key={idx} className="py-3 flex flex-col sm:flex-row gap-3 text-xs">
                <div className="sm:w-32 flex-shrink-0">
                  <div className="font-mono font-extrabold text-[#183325]">
                    {step.timeRange}
                  </div>
                  <div className="text-[11px] text-stone-400">{step.duration}</div>
                </div>
                <div className="flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-sm text-stone-900">{step.activityName}</strong>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-stone-100 text-stone-700 text-[11px] font-semibold">
                      <MapPin className="w-3 h-3 text-emerald-700" />
                      {step.location}
                    </span>
                  </div>
                  <p className="text-stone-600 leading-relaxed">{step.goalAndContent}</p>
                  {isStaffView && step.supportNotes && (
                    <p className="text-[11px] text-amber-800/90">
                      执行保障：{step.supportNotes}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    );
  };

  const handleSaveRouteTemplate = useCallback(
    async ({ name, description }: { name: string; description: string }) => {
      if (!currentPlan) return false;
      const markers =
        currentPlan.mapRouteMarkers && currentPlan.mapRouteMarkers.length > 0
          ? currentPlan.mapRouteMarkers
          : parkMap?.imageDataUrl
            ? buildInitialMapMarkersFromPlan(currentPlan, parkMap)
            : [];
      if (markers.length === 0) {
        setFeedback({ type: 'error', text: '当前路线没有可保存的点位' });
        return false;
      }

      const routeStyle = currentPlan.mapRouteStyle ?? 'polyline';
      if (!canEdit || !ownerKey) {
        setFeedback({ type: 'error', text: '请先登录后再保存路线模板' });
        return false;
      }

      setSavingTemplate(true);
      try {
        const res = await fetch('/api/ai-knowledge/route-templates', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            description,
            routeStyle,
            markers,
          }),
        });
        if (res.status === 401) {
          handleUnauthorized();
          return false;
        }
        const data = (await res.json()) as {
          ok?: boolean;
          templates?: ParkRouteTemplate[];
          error?: string;
        };
        if (!res.ok || !data.ok) {
          setFeedback({ type: 'error', text: data.error || '保存路线模板失败' });
          return false;
        }
        const nextList = data.templates || [];
        setRouteTemplates(nextList);
        saveLocalRouteTemplates(nextList, ownerKey);
        setFeedback({
          type: 'success',
          text: `已保存园区路线模板「${name}」，后续新建方案可一键整线套用或仅套用折线！`,
        });
        return true;
      } catch {
        setFeedback({ type: 'error', text: '保存路线模板时网络异常' });
        return false;
      } finally {
        setSavingTemplate(false);
      }
    },
    [currentPlan, parkMap, canEdit, ownerKey, handleUnauthorized]
  );

  const handleSaveRoadEdgesFromMarkers = useCallback(
    async (markers: PlanMapMarker[]) => {
      if (!parkMap) return;
      if (!canEdit) {
        setFeedback({ type: 'error', text: '请先登录后再保存园区路网' });
        return;
      }
      setSavingRoadEdges(true);
      try {
        const extracted = extractRoadEdgesFromMarkers(
          markers,
          parkMap.zones || [],
          parkMap.roadEdges || []
        );
        if (extracted.addedCount === 0 && extracted.updatedCount === 0) {
          setFeedback({
            type: 'error',
            text: '当前路线相邻点位未形成有效路段，无法沉淀园区道路',
          });
          return;
        }
        const res = await fetch('/api/ai-knowledge/park-map', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'save',
            mapName: parkMap.mapName,
            imageDataUrl: parkMap.imageDataUrl,
            overallLayoutSummary: parkMap.overallLayoutSummary,
            walkingRoutes: parkMap.walkingRoutes,
            zones: parkMap.zones,
            roadEdges: extracted.roadEdges,
            autoImportZones: false,
          }),
        });
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        const data = (await res.json()) as {
          ok?: boolean;
          parkMap?: ParkMapData;
          error?: string;
        };
        if (!res.ok || !data.parkMap) {
          setFeedback({ type: 'error', text: data.error || '保存园区路网失败' });
          return;
        }
        setParkMap(data.parkMap);
        setFeedback({
          type: 'success',
          text: `已将当前调整好的真实道路沉淀至园区路网（新增 ${extracted.addedCount} 条、更新 ${extracted.updatedCount} 条）！后续新建或重置路线将自动沿园路走向规划。`,
        });
      } catch {
        setFeedback({ type: 'error', text: '保存园区路网时网络异常，请重试' });
      } finally {
        setSavingRoadEdges(false);
      }
    },
    [parkMap, canEdit, handleUnauthorized]
  );

  const handleDeleteRouteTemplate = useCallback(
    async (id: string) => {
      if (!canEdit || !ownerKey) {
        setFeedback({ type: 'error', text: '请先登录后再删除路线模板' });
        return;
      }
      try {
        const res = await fetch(
          `/api/ai-knowledge/route-templates?id=${encodeURIComponent(id)}`,
          { method: 'DELETE' }
        );
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        const data = (await res.json()) as {
          ok?: boolean;
          templates?: ParkRouteTemplate[];
        };
        if (res.ok && data.ok && Array.isArray(data.templates)) {
          setRouteTemplates(data.templates);
          saveLocalRouteTemplates(data.templates, ownerKey);
        }
      } catch {
        setFeedback({ type: 'error', text: '删除路线模板失败' });
      }
    },
    [canEdit, ownerKey, handleUnauthorized]
  );

  const handleGenerateWechatPoster = useCallback(async () => {
    if (!currentPlan) return;
    setGeneratingPoster(true);
    try {
      const isRainy = routeLayer === 'rainy';
      const markers = parkMap?.imageDataUrl
        ? isRainy
          ? currentPlan.rainyMapRouteMarkers && currentPlan.rainyMapRouteMarkers.length > 0
            ? currentPlan.rainyMapRouteMarkers
            : buildInitialRainyMarkersFromPlan(currentPlan, parkMap)
          : currentPlan.mapRouteMarkers && currentPlan.mapRouteMarkers.length > 0
            ? currentPlan.mapRouteMarkers
            : buildInitialMapMarkersFromPlan(currentPlan, parkMap)
        : [];
      const style = isRainy
        ? (currentPlan.rainyMapRouteStyle ?? 'polyline')
        : (currentPlan.mapRouteStyle ?? 'polyline');
      const url = await renderPlanWechatPosterToDataUrl(
        currentPlan,
        parkMap?.imageDataUrl,
        markers,
        style,
        planVariant,
        {
          compactLabels: compactMapLabels,
          layerLabel: isRainy ? '🌧️ 雨天室内备选线' : undefined,
        }
      );
      setPosterPreviewUrl(url);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : '生成微信长图失败',
      });
    } finally {
      setGeneratingPoster(false);
    }
  }, [currentPlan, parkMap, routeLayer, planVariant, compactMapLabels]);

  const checkConflictsForDate = useCallback(
    async (dateStr: string, plan: OfficialStudyPlan) => {
      setCheckingScheduleConflicts(true);
      try {
        const res = await fetch('/api/learning-calendar', { cache: 'no-store' });
        const data = (await res.json()) as {
          events?: Array<{
            id?: string;
            date?: string;
            startTime?: string;
            name?: string;
            people?: string;
            place?: string;
          }>;
        };
        if (res.ok && Array.isArray(data.events)) {
          setScheduleConflicts(detectCalendarDateConflicts(data.events, dateStr, plan));
        } else {
          setScheduleConflicts([]);
        }
      } catch {
        setScheduleConflicts([]);
      } finally {
        setCheckingScheduleConflicts(false);
      }
    },
    []
  );

  const handleOpenPushScheduleModal = useCallback(() => {
    if (!currentPlan) return;
    const basePayload = buildCalendarEventPayloadFromPlan(currentPlan, {
      date: scheduleDate,
    });
    setScheduleStartTime(basePayload.startTime);
    setSchedulePlace(basePayload.place);
    setScheduleNote(basePayload.note);
    setShowScheduleModal(true);
    void checkConflictsForDate(scheduleDate, currentPlan);
  }, [currentPlan, scheduleDate, checkConflictsForDate]);

  const handleConfirmPushSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPlan) return;
    setPushingSchedule(true);
    try {
      const payload = buildCalendarEventPayloadFromPlan(currentPlan, {
        date: scheduleDate,
        startTime: scheduleStartTime,
        place: schedulePlace,
        note: scheduleNote,
      });
      const res = await fetch('/api/learning-calendar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || '转入排期执行日历失败' });
        return;
      }
      setShowScheduleModal(false);
      setFeedback({
        type: 'success',
        text: `已成功将「${currentPlan.docTitle}」转入 ${scheduleDate} 排期执行日历！可前往顶部「排期执行」查看。`,
      });
    } catch {
      setFeedback({ type: 'error', text: '转入排期网络异常，请稍后重试' });
    } finally {
      setPushingSchedule(false);
    }
  };

  const handleRouteLayerChange = useCallback(
    (nextLayer: 'sunny' | 'rainy') => {
      setRouteLayer(nextLayer);
      if (
        nextLayer === 'rainy' &&
        currentPlan &&
        parkMap?.imageDataUrl &&
        (!currentPlan.rainyMapRouteMarkers || currentPlan.rainyMapRouteMarkers.length === 0)
      ) {
        const initialRainy = buildInitialRainyMarkersFromPlan(currentPlan, parkMap);
        setCurrentPlan((prev) =>
          prev
            ? {
                ...prev,
                rainyMapRouteMarkers: initialRainy,
                rainyMapRouteStyle: prev.rainyMapRouteStyle ?? prev.mapRouteStyle ?? 'polyline',
              }
            : prev
        );
      }
    },
    [currentPlan, parkMap]
  );

  const renderPlanMapRouteEditor = () => {
    if (!currentPlan || !parkMap?.imageDataUrl) return null;
    const isRainy = routeLayer === 'rainy';
    const activeMarkers = isRainy
      ? currentPlan.rainyMapRouteMarkers && currentPlan.rainyMapRouteMarkers.length > 0
        ? currentPlan.rainyMapRouteMarkers
        : buildInitialRainyMarkersFromPlan(currentPlan, parkMap)
      : currentPlan.mapRouteMarkers && currentPlan.mapRouteMarkers.length > 0
        ? currentPlan.mapRouteMarkers
        : buildInitialMapMarkersFromPlan(currentPlan, parkMap);
    const activeStyle = isRainy
      ? (currentPlan.rainyMapRouteStyle ?? currentPlan.mapRouteStyle ?? 'polyline')
      : (currentPlan.mapRouteStyle ?? 'polyline');
    const outOfSync =
      !isRainy &&
      isMarkersOutOfSyncWithSchedule(activeMarkers, currentPlan.schedule || []);

    return (
      <ParkMapRouteEditor
        mapImageDataUrl={parkMap.imageDataUrl}
        mapName={parkMap.mapName}
        planTitle={`${currentPlan.docTitle}${isRainy ? '（雨天室内备选线）' : ''}`}
        zones={parkMap.zones}
        roadEdges={parkMap.roadEdges}
        markers={activeMarkers}
        routeStyle={activeStyle}
        onSaveRoadEdgesFromMarkers={handleSaveRoadEdgesFromMarkers}
        savingRoadEdges={savingRoadEdges}
        onRouteStyleChange={(style) => {
          setRouteDirty(true);
          setCurrentPlan((prev) =>
            prev
              ? isRainy
                ? { ...prev, rainyMapRouteStyle: style }
                : { ...prev, mapRouteStyle: style }
              : prev
          );
        }}
        onChange={(nextMarkers: PlanMapMarker[]) => {
          setRouteDirty(true);
          setCurrentPlan((prev) =>
            prev
              ? isRainy
                ? { ...prev, rainyMapRouteMarkers: nextMarkers }
                : { ...prev, mapRouteMarkers: nextMarkers }
              : prev
          );
        }}
        onResetFromSchedule={() => {
          setRouteDirty(true);
          setCurrentPlan((prev) => {
            if (!prev) return prev;
            if (isRainy) {
              return {
                ...prev,
                rainyMapRouteMarkers: buildInitialRainyMarkersFromPlan(
                  { ...prev, rainyMapRouteMarkers: undefined },
                  parkMap
                ),
              };
            }
            return {
              ...prev,
              mapRouteMarkers: buildInitialMapMarkersFromPlan(
                { ...prev, mapRouteMarkers: undefined },
                parkMap
              ),
            };
          });
        }}
        onSaveRoute={() => void handleSavePlanRoute(currentPlan, false)}
        savingRoute={savingRoute}
        routeDirty={routeDirty}
        lastSavedAt={routeLastSavedAt}
        scheduleOutOfSync={outOfSync}
        onSyncToSchedule={isRainy ? undefined : handleSyncMarkersToSchedule}
        routeTemplates={routeTemplates}
        savingTemplate={savingTemplate}
        onSaveTemplate={handleSaveRouteTemplate}
        onDeleteTemplate={handleDeleteRouteTemplate}
        onApplyTemplateNotice={(text) => setFeedback({ type: 'success', text })}
        routeLayer={routeLayer}
        onRouteLayerChange={handleRouteLayerChange}
        rainyMarkerCount={currentPlan.rainyMapRouteMarkers?.length ?? 0}
        compactLabels={compactMapLabels}
        onCompactLabelsChange={setCompactMapLabels}
      />
    );
  };

  const handleSavePlanToKnowledge = async () => {
    if (!currentPlan) return;
    setFeedback(null);
    try {
      const res = await fetch('/api/ai-planner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_to_knowledge', plan: currentPlan }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || '沉淀失败' });
        return;
      }
      setFeedback({
        type: 'success',
        text: '已将该方案成功沉淀至「内部案例与经验库」，后续策划将自动学习复用！',
      });
      void loadKnowledge();
    } catch {
      setFeedback({ type: 'error', text: '请求失败' });
    }
  };

  const handleSyncInternalSchemes = async () => {
    setSyncingSchemes(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/ai-knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sync_internal_schemes' }),
      });
      const data = (await res.json()) as {
        importedCount?: number;
        totalScanned?: number;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || '同步失败' });
        return;
      }
      setFeedback({
        type: 'success',
        text: `已扫描现有研学方案库 ${data.totalScanned ?? 0} 份文档，新沉淀 ${data.importedCount ?? 0} 条到内部案例库！`,
      });
      void loadKnowledge();
    } catch {
      setFeedback({ type: 'error', text: '同步请求失败' });
    } finally {
      setSyncingSchemes(false);
    }
  };

  const handleUploadFileToKnowledge = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setParsingDocFile(true);
    setFeedback(null);
    try {
      const parsed = await parseKnowledgeDocFile(file);
      setIsNewEntry(true);
      setEditingEntry({
        scope: activeScope,
        title: parsed.title,
        category:
          activeScope === 'park_resource'
            ? '园区实景场地'
            : activeScope === 'external_reference'
            ? '外部导入案例'
            : activeScope === 'cost_pricing'
            ? '成本与报价标准'
            : '内部历史方案',
        tags: '',
        capacity: '',
        durationHint: '',
        seasonHint: '',
        content: parsed.rawText.slice(0, 18000),
        sourceName: parsed.pageCount
          ? `导入文件：${file.name}（${parsed.pageCount} 页）`
          : `导入文件：${file.name}`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : '文件解析失败，请使用 .pdf / .docx / .txt / .md（最大 30MB）',
      });
    } finally {
      setParsingDocFile(false);
    }
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEntry) return;
    setSavingEntry(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/ai-knowledge', {
        method: isNewEntry ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingEntry),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || '保存失败' });
        return;
      }
      setEditingEntry(null);
      setFeedback({ type: 'success', text: isNewEntry ? '已添加到知识库' : '知识条目已更新' });
      void loadKnowledge();
      void loadParkMap();
    } catch {
      setFeedback({ type: 'error', text: '保存请求失败' });
    } finally {
      setSavingEntry(false);
    }
  };

  const handleToggleEntryActive = async (entry: KnowledgeEntry) => {
    const res = await fetch('/api/ai-knowledge', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: entry.id, isActive: !entry.isActive }),
    });
    if (res.ok) void loadKnowledge();
  };

  const openSocialModal = (defaultPlatform: SocialPlatform = 'xiaohongshu') => {
    setSocialPlatform(defaultPlatform);
    setSocialInput('');
    setSocialNotice(null);
    setSocialDraft(null);
    setShowSocialModal(true);
  };

  const handleSocialInputChange = (val: string) => {
    setSocialInput(val);
    if (/douyin\.com|iesdouyin\.com|打开抖音/i.test(val)) {
      setSocialPlatform('douyin');
    } else if (/xiaohongshu\.com|xhslink\.com|小红书/i.test(val)) {
      setSocialPlatform('xiaohongshu');
    }
  };

  const handleParseSocial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!socialInput.trim()) return;
    setSocialParsing(true);
    setSocialNotice(null);
    const endpoint =
      socialPlatform === 'douyin'
        ? '/api/ai-knowledge/import-douyin'
        : '/api/ai-knowledge/import-xhs';
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: socialInput }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        fetched?: boolean;
        notice?: string;
        draft?: {
          title: string;
          category?: string;
          tags: string;
          content: string;
          images?: string[];
          sourceName: string;
          sourceUrl?: string;
        };
        error?: string;
      };
      if (!res.ok || !data.draft) {
        setSocialNotice({ type: 'error', text: data.error || '解析失败，请检查链接格式' });
        return;
      }
      setSocialDraft({
        title: data.draft.title,
        category:
          data.draft.category ||
          (socialPlatform === 'douyin' ? '抖音研学灵感' : '小红书研学灵感'),
        tags: data.draft.tags,
        content: data.draft.content,
        images: data.draft.images ?? [],
        sourceName: data.draft.sourceName,
        sourceUrl: data.draft.sourceUrl,
      });
      setSocialNotice({
        type: data.fetched ? 'info' : 'warn',
        text: data.notice || '解析完成，确认内容后存入外部学习库。',
      });
    } catch {
      setSocialNotice({ type: 'error', text: '网络请求失败，请稍后重试' });
    } finally {
      setSocialParsing(false);
    }
  };

  const handleAddSocialImages = async (files: FileList | File[]) => {
    const fileArr = Array.from(files).slice(0, 6);
    if (fileArr.length === 0) return;
    setSocialScreenshotParsing(true);
    try {
      const compressed: string[] = [];
      for (const f of fileArr) {
        if (!f.type.startsWith('image/')) continue;
        const url = await compressImageToWebpDataUrl(f, 960, 0.78);
        if (url.length <= 380_000) compressed.push(url);
      }
      if (compressed.length === 0) return;

      setSocialDraft((prev) => {
        if (!prev) {
          return {
            title: '小红书研学图文笔记',
            category: '小红书研学灵感',
            tags: '小红书,外部灵感',
            content: '',
            images: compressed.slice(0, 6),
            sourceName: socialInput.trim() ? `小红书图文｜${socialInput.trim().slice(0, 60)}` : '小红书图文导入',
          };
        }
        const merged = [...(prev.images || []), ...compressed].slice(0, 6);
        return { ...prev, images: merged };
      });
      setSocialNotice({
        type: 'info',
        text: `已添加 ${compressed.length} 张配图到图文画廊；可点击「AI 提炼课程结构」结合图片与文字一起学习。`,
      });
    } catch (err) {
      setSocialNotice({
        type: 'error',
        text: err instanceof Error ? err.message : '图片压缩失败',
      });
    } finally {
      setSocialScreenshotParsing(false);
    }
  };

  const handleXhsScreenshotFile = async (file: File) => {
    setSocialScreenshotParsing(true);
    setSocialNotice(null);
    try {
      const imageDataUrl = await compressImageToWebpDataUrl(file, 960, 0.78);
      const res = await fetch('/api/ai-knowledge/import-xhs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'parse_screenshot',
          imageDataUrl,
          input: socialInput,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        notice?: string;
        draft?: {
          title: string;
          category?: string;
          tags: string;
          content: string;
          images?: string[];
          sourceName: string;
          sourceUrl?: string;
        };
        error?: string;
      };
      if (!res.ok || !data.draft) {
        // 即使当前模型不支持图片 OCR，也把截图保存进配图画廊
        await handleAddSocialImages([file]);
        setSocialNotice({
          type: 'warn',
          text: data.error || '截图已保存到下方配图画廊，可补充复制文字后保存',
        });
        return;
      }
      setSocialDraft({
        title: data.draft.title,
        category: data.draft.category || '小红书研学灵感',
        tags: data.draft.tags,
        content: data.draft.content,
        images: data.draft.images && data.draft.images.length > 0 ? data.draft.images : [imageDataUrl],
        sourceName: data.draft.sourceName,
        sourceUrl: data.draft.sourceUrl,
      });
      setSocialNotice({
        type: 'info',
        text: data.notice || '已通过 AI 识图提取截图课程内容，请核对后保存。',
      });
    } catch (err) {
      setSocialNotice({
        type: 'error',
        text: err instanceof Error ? err.message : '读取截图失败，请重试',
      });
    } finally {
      setSocialScreenshotParsing(false);
    }
  };

  const handleXhsModalPaste = (e: React.ClipboardEvent) => {
    if (socialPlatform !== 'xiaohongshu') return;
    const items = Array.from(e.clipboardData?.items || []);
    const imgFiles = items
      .filter((it) => it.type.startsWith('image/'))
      .map((it) => it.getAsFile())
      .filter((f): f is File => f !== null);
    if (imgFiles.length === 0) return;
    e.preventDefault();
    if (!socialDraft && imgFiles.length === 1) {
      void handleXhsScreenshotFile(imgFiles[0]);
    } else {
      void handleAddSocialImages(imgFiles);
    }
  };

  const handleRefineSocialDraft = async () => {
    if (!socialDraft || (!socialDraft.content.trim() && (!socialDraft.images || socialDraft.images.length === 0))) return;
    setSocialRefining(true);
    setSocialNotice(null);
    try {
      const res = await fetch('/api/ai-knowledge/import-xhs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'refine_text',
          rawText: socialDraft.content,
          title: socialDraft.title,
          sourceUrl: socialDraft.sourceUrl || '',
          images: socialDraft.images || [],
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        notice?: string;
        draft?: {
          title: string;
          category?: string;
          tags: string;
          content: string;
          images?: string[];
          sourceName: string;
          sourceUrl?: string;
        };
        error?: string;
      };
      if (!res.ok || !data.draft) {
        setSocialNotice({
          type: 'warn',
          text: data.error || '提炼课程结构失败，可继续直接编辑保存',
        });
        return;
      }
      setSocialDraft({
        title: data.draft.title,
        category: data.draft.category || socialDraft.category,
        tags: data.draft.tags,
        content: data.draft.content,
        images: data.draft.images && data.draft.images.length > 0 ? data.draft.images : socialDraft.images,
        sourceName: data.draft.sourceName,
        sourceUrl: data.draft.sourceUrl || socialDraft.sourceUrl,
      });
      setSocialNotice({
        type: 'info',
        text: data.notice || '已提炼课程亮点、活动环节与研学收获，请核对后保存。',
      });
    } catch {
      setSocialNotice({ type: 'error', text: 'AI 提炼请求失败，请稍后重试' });
    } finally {
      setSocialRefining(false);
    }
  };

  const handleSaveSocialDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!socialDraft) return;
    setSavingEntry(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/ai-knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope: 'external_reference',
          category: socialDraft.category,
          title: socialDraft.title,
          tags: socialDraft.tags,
          content: socialDraft.content,
          images: socialDraft.images || [],
          sourceName: socialDraft.sourceName,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setSocialNotice({ type: 'error', text: data.error || '保存失败' });
        return;
      }
      setShowSocialModal(false);
      setActiveScope('external_reference');
      setFeedback({
        type: 'success',
        text: `已将${socialPlatform === 'douyin' ? '抖音视频' : '小红书笔记'}「${socialDraft.title}」存入外部学习库！`,
      });
      void loadKnowledge();
    } catch {
      setSocialNotice({ type: 'error', text: '保存请求失败，请重试' });
    } finally {
      setSavingEntry(false);
    }
  };

  const openParkMapModal = (initialTab: 'pins' | 'roads' = 'pins') => {
    setMapNotice(null);
    setMapPdfTextHint('');
    setParkMapInitialTab(initialTab);
    const parkResources = knowledgeItems.filter(
      (k) => k.scope === 'park_resource' && k.isActive !== false
    );
    if (parkMap) {
      const merged = mergeParkResourcesIntoMapZones(
        parkMap.zones.map((z) => ({ ...z, selected: true })),
        parkResources
      );
      setMapDraft({
        ...parkMap,
        zones: merged.zones,
        roadEdges: parkMap.roadEdges || [],
      });
    } else {
      const merged = mergeParkResourcesIntoMapZones<ParkMapZoneItem>([], parkResources);
      setMapDraft({
        mapName: '苏州江南农耕文化园平面图',
        imageDataUrl: '',
        overallLayoutSummary: '',
        walkingRoutes: [],
        zones: merged.zones,
        roadEdges: [],
      });
    }
    setShowParkMapModal(true);
  };

  const handleSelectParkMapFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMapNotice(null);
    setMapLoadingFile(true);
    try {
      const isPdf =
        file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      let dataUrl = '';
      let pdfHint = '';
      let extraMsg = '';

      if (isPdf) {
        const rendered = await renderPdfFirstPageToWebpDataUrl(file, 1400);
        dataUrl = rendered.imageDataUrl;
        pdfHint = rendered.pdfTextHint;
        extraMsg =
          rendered.pageCount > 1
            ? `（PDF 共 ${rendered.pageCount} 页，已自动渲染第 1 页${pdfHint ? '并提取矢量文字标注' : ''}）`
            : pdfHint
            ? '（已渲染 PDF 并提取矢量文字标注，识别更准确）'
            : '（已渲染 PDF 平面图）';
      } else {
        dataUrl = await compressImageToWebpDataUrl(file, 1400, 0.85);
        if (dataUrl.length > 1_100_000) {
          dataUrl = await compressImageToWebpDataUrl(file, 1080, 0.76);
        }
      }

      setMapPdfTextHint(pdfHint);
      setMapDraft((prev) => ({
        ...prev,
        mapName: file.name.replace(/\.[^.]+$/, '') || prev.mapName,
        imageDataUrl: dataUrl,
      }));
      setMapNotice({
        type: 'info',
        text: `园区地图已加载完成${extraMsg}，点击下方「AI 识别功能分区」即可自动提取分区与空间动线。`,
      });
    } catch (err) {
      setMapNotice({
        type: 'error',
        text: err instanceof Error ? err.message : '读取园区地图文件失败',
      });
    } finally {
      setMapLoadingFile(false);
    }
  };

  const handleRecognizeParkMap = async () => {
    if (!mapDraft.imageDataUrl) {
      setMapNotice({ type: 'error', text: '请先上传一张园区平面图（图片或 PDF）' });
      return;
    }
    setMapRecognizing(true);
    setMapNotice(null);
    try {
      const res = await fetch('/api/ai-knowledge/park-map', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'recognize',
          mapName: mapDraft.mapName,
          imageDataUrl: mapDraft.imageDataUrl,
          pdfTextHint: mapPdfTextHint || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        recognized?: boolean;
        warning?: string;
        parkMap?: ParkMapData;
        error?: string;
      };
      if (!res.ok || !data.parkMap) {
        setMapNotice({ type: 'error', text: data.error || '识别园区地图失败' });
        return;
      }
      setParkMap(data.parkMap);
      setMapDraft({
        ...data.parkMap,
        zones: (data.parkMap.zones || []).map((z) => ({ ...z, selected: true })),
        roadEdges: data.parkMap.roadEdges || [],
      });
      if (data.recognized) {
        setMapNotice({
          type: 'info',
          text: `AI 已识别出 ${data.parkMap.zones.length} 个园区功能分区！请核对或补充细节后，点击「保存并同步至园区设施库」。`,
        });
      } else {
        setMapNotice({
          type: 'warn',
          text:
            data.warning ||
            '已保存地图图片。您可在下方点击「+ 手动添加分区」补充功能分区信息，保存后同样能增强 AI 策划动线可靠性。',
        });
      }
    } catch {
      setMapNotice({ type: 'error', text: '请求识别园区地图失败，请重试' });
    } finally {
      setMapRecognizing(false);
    }
  };

  const handleSaveParkMapAndSync = async (e: React.FormEvent) => {
    e.preventDefault();
    setMapSaving(true);
    setMapNotice(null);
    try {
      const selectedTitles = mapDraft.zones
        .filter((z) => z.selected !== false && z.title.trim())
        .map((z) => z.title.trim());

      const res = await fetch('/api/ai-knowledge/park-map', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save',
          mapName: mapDraft.mapName,
          imageDataUrl: mapDraft.imageDataUrl,
          overallLayoutSummary: mapDraft.overallLayoutSummary,
          walkingRoutes: mapDraft.walkingRoutes,
          zones: mapDraft.zones.filter((z) => z.title.trim()),
          roadEdges: mapDraft.roadEdges || [],
          autoImportZones: selectedTitles.length > 0,
          selectedTitles,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        parkMap?: ParkMapData;
        importedCount?: number;
        updatedCount?: number;
        error?: string;
      };
      if (!res.ok || !data.parkMap) {
        setMapNotice({ type: 'error', text: data.error || '保存园区地图失败' });
        return;
      }
      setParkMap(data.parkMap);
      setShowParkMapModal(false);
      setActiveScope('park_resource');
      setFeedback({
        type: 'success',
        text: `园区地图已保存！已同步 ${data.importedCount ?? 0} 个新分区、更新 ${data.updatedCount ?? 0} 个已有分区到「园区实景设施」，AI 策划将自动参照空间动线执行！`,
      });
      void loadKnowledge();
    } catch {
      setMapNotice({ type: 'error', text: '保存请求失败，请重试' });
    } finally {
      setMapSaving(false);
    }
  };

  const handleDeleteEntry = async (entry: KnowledgeEntry) => {
    if (!window.confirm(`确定删除知识条目「${entry.title}」？`)) return;
    const res = await fetch(`/api/ai-knowledge?id=${encodeURIComponent(entry.id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      setFeedback({ type: 'success', text: `已删除「${entry.title}」` });
      void loadKnowledge();
      if (entry.scope === 'park_resource') {
        void loadParkMap();
      }
    }
  };

  const handleDeleteHistoryPlan = async (id: string, title: string) => {
    if (!window.confirm(`确定删除历史方案「${title}」？`)) return;
    const res = await fetch(`/api/ai-planner?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      void loadPlannerHistory();
    }
  };

  const scopedItems = knowledgeItems.filter((item) => item.scope === activeScope);
  const scopeInfo = SCOPE_META[activeScope];

  if (authStatus === 'loading') {
    return (
      <div className="bg-white rounded-2xl border border-[#e5d5c3] p-10 text-center space-y-3">
        <RefreshCw className="w-6 h-6 animate-spin text-[#183325] mx-auto" />
        <p className="text-sm font-bold text-[#121212]">正在校验当前操作账号登录状态…</p>
        <p className="text-xs text-[#7e7e7d]">已开启账号数据隔离，仅登录后可加载个人知识库与历史策划方案</p>
      </div>
    );
  }

  if (authStatus === 'unauthenticated' || !currentUser) {
    return (
      <div className="bg-white rounded-2xl border border-[#e5d5c3] p-6 sm:p-10 max-w-2xl mx-auto text-center space-y-5 shadow-sm">
        <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6 text-amber-700" />
        </div>
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-stone-100 text-stone-700 text-xs font-bold">
            <span>仅限已登录账号使用 · 按账号独立保存数据</span>
          </div>
          <h2 className="text-xl font-extrabold text-[#121212]">
            请先登录账号后再使用 AI 研学知识库与线路策划台
          </h2>
          <p className="text-xs sm:text-sm text-[#474645] leading-relaxed">
            未登录访客无法查看或使用该区域的知识库、园区地图、路线模板、已生成方案及历史档案。
            登录后，您配置与保存的全部内容将独立保存在您自己的操作账号中，与其他成员互不干扰。
          </p>
        </div>

        <div className="pt-2 flex flex-col items-center gap-3">
          {googleClientId ? (
            <GoogleSignIn
              clientId={googleClientId}
              onSuccess={() => {
                window.location.reload();
              }}
            />
          ) : (
            <p className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-4 py-2 rounded-xl">
              请点击页面右上角「Google 登录」完成身份验证后刷新即可使用
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 顶部标题与标签切换 */}
      {!compactHeader && (
        <div className="bg-white rounded-2xl border border-[#e5d5c3] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              <span>内外知识分离 · 园区实景落地 · 公文规范导出</span>
            </div>
            <h1 className="text-2xl font-extrabold text-[#121212]">
              AI 研学知识库与智能线路策划台
            </h1>
            <p className="text-xs sm:text-sm text-[#474645] mt-1">
              积累园区硬件资源、内部实战案例与外部借鉴灵感，随时响应突发需求生成可落地线路，并一键导出国标 A4 公文 Word。
            </p>
          </div>
          <div className="text-xs bg-[#fbfaf9] border border-[#e5d5c3] rounded-xl px-4 py-3 space-y-1 flex-shrink-0">
            <div className="font-bold text-[#121212]">
              知识储备：园区设施 {counts.park_resource} · 内部案例 {counts.internal_case} · 外部参考 {counts.external_reference} · 成本报价 {counts.cost_pricing}
            </div>
            <div className="text-[#7e7e7d]">
              AI 引擎：{aiReady ? '已连接大模型 + 知识检索增强' : '智能知识检索合成引擎'}
              {parkMap ? ` · 🗺️ 已挂载园区地图（${parkMap.zones.length}个分区）` : ''}
            </div>
          </div>
        </div>
      )}

      {/* 导航页签 */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-2 rounded-2xl border border-stone-200">
        <div className="flex flex-wrap gap-2">
          {[
            { key: 'planner' as MainTab, label: '突发需求 · AI 线路策划', icon: Sparkles },
            { key: 'knowledge' as MainTab, label: `内外分离知识库 (${counts.total})`, icon: BookOpen },
            { key: 'history' as MainTab, label: `历史方案档案 (${historyPlans.length})`, icon: History },
          ].map((t) => {
            const Icon = t.icon;
            const active = mainTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setMainTab(t.key)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                  active
                    ? 'bg-[#183325] text-white'
                    : 'text-stone-600 hover:bg-stone-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <span className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full font-semibold">
          当前操作账号：{currentUser.email} · 数据独立保存
        </span>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-red-50 text-red-700 border-red-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* ==================== TAB 1: AI 线路策划 ==================== */}
      {mainTab === 'planner' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* 左侧：突发需求输入 */}
          <form
            onSubmit={handleGeneratePlan}
            className="lg:col-span-4 bg-white rounded-2xl border border-stone-200 p-5 space-y-4 sticky top-20"
          >
            <div className="pb-3 border-b border-stone-100 flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-stone-900">输入突发研学需求</h2>
                <p className="text-[11px] text-stone-500 mt-0.5">
                  粘贴或输入需求文本，系统将自动识别下方字段并联动园区知识库生成方案。
                </p>
              </div>
              {(demand.prompt ||
                demand.audience ||
                demand.peopleCount ||
                demand.durationHours ||
                demand.startTime ||
                demand.seasonOrDate ||
                demand.specialConstraints) && (
                <button
                  type="button"
                  onClick={handleResetDemand}
                  className="text-[11px] font-bold text-stone-500 hover:text-stone-800 px-2 py-1 rounded-lg hover:bg-stone-100 shrink-0 transition-colors"
                >
                  清空
                </button>
              )}
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-stone-700">突发需求 / 主题说明 *</label>
                  {demand.prompt.trim() && (
                    <button
                      type="button"
                      disabled={extractingFields}
                      onClick={() => {
                        clearManualFields();
                        applyAutoExtractFromPrompt(demand.prompt, {});
                        triggerAiExtract(demand.prompt, true);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#27563c] hover:text-[#183325] disabled:opacity-60 transition-colors"
                    >
                      {extractingFields && <RefreshCw className="w-3 h-3 animate-spin" />}
                      <span>{extractingFields ? '识别中…' : '重新识别字段'}</span>
                    </button>
                  )}
                </div>
                <textarea
                  rows={4}
                  required
                  value={demand.prompt}
                  onPaste={(e) => {
                    const el = e.currentTarget;
                    const isReplacingAll =
                      !el.value.trim() ||
                      (el.selectionStart === 0 && el.selectionEnd === el.value.length);
                    if (isReplacingAll) {
                      clearManualFields();
                    }
                  }}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    applyAutoExtractFromPrompt(nextVal, manualFieldsRef.current);
                    triggerAiExtract(nextVal, false);
                  }}
                  placeholder="请粘贴或输入研学需求内容，下方受众、人数、时长、日期、特殊要求将自动识别填充…"
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 focus:outline-none focus:border-[#183325]"
                />
                <DemandAudioInputBar
                  disabled={generating}
                  onAppendTranscript={handleAppendVoiceTranscript}
                />
                {(autoMatchedLabels.length > 0 || extractingFields) && (
                  <div className="mt-1.5 text-[11px] text-emerald-800 bg-emerald-50/80 border border-emerald-200/80 rounded-lg px-2.5 py-1 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {extractingFields ? (
                        <RefreshCw className="w-3.5 h-3.5 text-emerald-700 shrink-0 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      )}
                      <span className="truncate">
                        {extractingFields && autoMatchedLabels.length === 0
                          ? 'AI 深度识别中…'
                          : `${extractMode === 'ai' ? '已 AI 智能识别' : '已自动识别'}：${autoMatchedLabels.join('、')}`}
                      </span>
                    </div>
                    {extractingFields && autoMatchedLabels.length > 0 && (
                      <span className="text-[10px] text-emerald-700 shrink-0">AI 深度识别中…</span>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-stone-700 mb-1">受众群体</label>
                  <input
                    type="text"
                    value={demand.audience}
                    onChange={(e) => {
                      markManualField('audience');
                      setDemand((prev) => ({ ...prev, audience: e.target.value }));
                    }}
                    placeholder="自动识别或手动填写"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">参与人数（人）</label>
                  <input
                    type="number"
                    min={1}
                    max={2000}
                    value={demand.peopleCount}
                    onChange={(e) => {
                      markManualField('peopleCount');
                      setDemand((prev) => ({ ...prev, peopleCount: e.target.value }));
                    }}
                    placeholder="自动识别"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-stone-700">活动总时长（小时）</label>
                  <div className="flex gap-1">
                    {[2, 3.5, 6, 12].map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => {
                          markManualField('durationHours');
                          setDemand((prev) => ({ ...prev, durationHours: String(h) }));
                        }}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                          Number(demand.durationHours) === h
                            ? 'bg-[#183325] text-white border-[#183325]'
                            : 'bg-stone-50 text-stone-600 border-stone-200'
                        }`}
                      >
                        {h}h
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="number"
                    step="0.5"
                    min={1}
                    max={72}
                    value={demand.durationHours}
                    onChange={(e) => {
                      markManualField('durationHours');
                      setDemand((prev) => ({ ...prev, durationHours: e.target.value }));
                    }}
                    placeholder="时长（小时）"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                  <input
                    type="text"
                    value={demand.startTime}
                    onChange={(e) => {
                      markManualField('startTime');
                      setDemand((prev) => ({ ...prev, startTime: e.target.value }));
                    }}
                    placeholder="开始时间（09:00）"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-stone-700 mb-1">季节 / 排期日期</label>
                <input
                  type="text"
                  value={demand.seasonOrDate}
                  onChange={(e) => {
                    markManualField('seasonOrDate');
                    setDemand((prev) => ({ ...prev, seasonOrDate: e.target.value }));
                  }}
                  placeholder="自动识别或手动填写"
                  className="w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </div>

              <div>
                <label className="block font-bold text-stone-700 mb-1">特殊限制或落地要求</label>
                <textarea
                  rows={3}
                  value={demand.specialConstraints}
                  onChange={(e) => {
                    markManualField('specialConstraints');
                    setDemand((prev) => ({ ...prev, specialConstraints: e.target.value }));
                  }}
                  placeholder="自动识别或手动填写"
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 focus:outline-none focus:border-[#183325]"
                />
              </div>

              {/* 群体适配与方案制定方向（自由勾选） */}
              <div className="p-3 rounded-xl bg-stone-50/90 border border-stone-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold text-stone-800 inline-flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-[#183325]" />
                    <span>群体适配与方案方向</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setMainTab('knowledge');
                      setActiveScope('cost_pricing');
                    }}
                    className="text-[10px] font-bold text-violet-700 hover:text-violet-900 inline-flex items-center gap-1"
                    title="随时录入单价、人工、餐标、毛利等成本报价规则供 AI 引用"
                  >
                    <Coins className="w-3 h-3" />
                    <span>喂养成本知识 ({counts.cost_pricing}) →</span>
                  </button>
                </div>

                <div className="space-y-1">
                  <div className="text-[10px] font-semibold text-stone-500">受众群体侧重（单选，已自动匹配可微调）</div>
                  <div className="flex flex-wrap gap-1.5">
                    {AUDIENCE_PROFILES.map((prof) => {
                      const active = demand.audienceProfile === prof.id;
                      return (
                        <button
                          key={prof.id}
                          type="button"
                          onClick={() => {
                            markManualField('audienceProfile');
                            setDemand((prev) => ({
                              ...prev,
                              audienceProfile: active ? '' : prof.id,
                            }));
                          }}
                          title={prof.guidance}
                          className={`px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors ${
                            active
                              ? 'bg-[#183325] text-white border-[#183325]'
                              : 'bg-white text-stone-700 border-stone-200 hover:border-stone-400'
                          }`}
                        >
                          {prof.label}
                        </button>
                      );
                    })}
                  </div>
                  {demand.audienceProfile && (
                    <div className="text-[10px] text-emerald-800 bg-emerald-50/70 border border-emerald-200/70 rounded-lg px-2 py-1">
                      策略：{AUDIENCE_PROFILES.find((p) => p.id === demand.audienceProfile)?.guidance}
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <div className="text-[10px] font-semibold text-stone-500">活动形式与制定方向（可多选）</div>
                  <div className="flex flex-wrap gap-1.5">
                    {PLAN_DIRECTION_OPTIONS.map((dir) => {
                      const active = demand.planDirections.includes(dir);
                      return (
                        <button
                          key={dir}
                          type="button"
                          onClick={() =>
                            setDemand((prev) => ({
                              ...prev,
                              planDirections: active
                                ? prev.planDirections.filter((d) => d !== dir)
                                : [...prev.planDirections, dir],
                            }))
                          }
                          className={`px-2 py-1 rounded-lg border text-[10px] font-semibold transition-colors ${
                            active
                              ? 'bg-[#27563c] text-white border-[#27563c]'
                              : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-100'
                          }`}
                        >
                          {active ? '✓ ' : ''}
                          {dir}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 自定义 / 批量导入关键词 */}
                <div className="space-y-1.5 pt-2 border-t border-stone-200/70">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-stone-500">
                      自定义 / 批量导入关键词（自动持久化，点选即生效）
                    </span>
                    <button
                      type="button"
                      onClick={() => keywordFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 hover:text-emerald-900"
                      title="支持导入 .txt 或 .csv 词表文件（逗号、顿号、空格或换行分隔）"
                    >
                      <Upload className="w-3 h-3" />
                      <span>导入词表(.txt/.csv)</span>
                    </button>
                    <input
                      ref={keywordFileInputRef}
                      type="file"
                      accept=".txt,.csv,text/plain,text/csv"
                      onChange={(e) => void handleImportKeywordsFile(e)}
                      className="hidden"
                    />
                  </div>

                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={keywordInput}
                      onChange={(e) => setKeywordInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          e.stopPropagation();
                          handleImportKeywordsText(keywordInput);
                        }
                      }}
                      placeholder="输入或粘贴多个词（逗号/顿号/空格分隔，如：不要游戏对抗、围炉煮茶）"
                      className="flex-1 min-w-0 px-2.5 py-1 rounded-lg border border-stone-200 bg-white text-[11px] focus:outline-none focus:border-[#183325]"
                    />
                    <button
                      type="button"
                      disabled={!keywordInput.trim()}
                      onClick={() => handleImportKeywordsText(keywordInput)}
                      className="px-2.5 py-1 rounded-lg bg-[#183325] hover:bg-[#234935] text-white text-[11px] font-bold disabled:opacity-40 shrink-0"
                    >
                      + 导入
                    </button>
                  </div>

                  {savedKeywords.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {savedKeywords.map((kw) => {
                        const selectedKw = demand.customKeywords.includes(kw);
                        return (
                          <span
                            key={kw}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-semibold transition-colors ${
                              selectedKw
                                ? 'bg-emerald-700 text-white border-emerald-700'
                                : 'bg-white text-stone-700 border-stone-200 hover:border-emerald-400'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setDemand((prev) => ({
                                  ...prev,
                                  customKeywords: selectedKw
                                    ? prev.customKeywords.filter((item) => item !== kw)
                                    : [...prev.customKeywords, kw].slice(0, 30),
                                }))
                              }
                            >
                              {selectedKw ? '✓ ' : ''}
                              {kw}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveSavedKeyword(kw)}
                              className={`ml-0.5 ${
                                selectedKw
                                  ? 'text-emerald-200 hover:text-white'
                                  : 'text-stone-400 hover:text-red-600'
                              }`}
                              title={`从常用关键词库中移除「${kw}」`}
                            >
                              ×
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* 1. 内部案例经验：自动匹配相近活动 + 可扩展勾选其他方案 */}
              {resourceMatch.internalCases.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-200 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-amber-950">
                    <div className="flex items-center gap-1.5 font-bold">
                      <FolderCheck className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                      <span>参考内部案例经验</span>
                    </div>
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white text-amber-800 border border-amber-200 font-bold">
                      已选 {demand.selectedInternalCaseIds.length} / {resourceMatch.internalCases.length}
                    </span>
                  </div>

                  {demand.selectedInternalCaseIds.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {demand.selectedInternalCaseIds.map((id) => {
                        const found = resourceMatch.internalCases.find((c) => c.id === id);
                        if (!found) return null;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => {
                              markManualField('internalCases');
                              setDemand((prev) => ({
                                ...prev,
                                selectedInternalCaseIds: prev.selectedInternalCaseIds.filter(
                                  (x) => x !== id
                                ),
                              }));
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-800 text-white text-[10px] font-semibold max-w-full"
                            title="点击取消勾选"
                          >
                            <span className="truncate max-w-[180px]">{found.title}</span>
                            <span>×</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-[10px] text-amber-900/75">
                      {demand.prompt.trim()
                        ? '暂未自动匹配到强相近内部案例，可展开手动勾选其他内部方案'
                        : '输入需求后将自动匹配相近内部案例，也可手动勾选'}
                    </p>
                  )}

                  <div className="pt-1.5 border-t border-amber-200/70 flex items-center justify-between gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setShowInternalPicker((prev) => !prev)}
                      className="inline-flex items-center gap-1 font-bold text-amber-900 hover:text-amber-950"
                    >
                      {showInternalPicker ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {showInternalPicker ? '收起内部方案列表' : '勾选 / 切换其他内部方案'}
                      </span>
                    </button>
                    {demand.selectedInternalCaseIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          markManualField('internalCases');
                          setDemand((prev) => ({ ...prev, selectedInternalCaseIds: [] }));
                        }}
                        className="text-[10px] text-stone-500 hover:text-stone-800"
                      >
                        清除已选
                      </button>
                    )}
                  </div>

                  {showInternalPicker && (
                    <div className="bg-white rounded-xl border border-amber-200 p-2 space-y-2">
                      <input
                        type="text"
                        value={internalSearch}
                        onChange={(e) => setInternalSearch(e.target.value)}
                        placeholder="搜索内部案例名称或标签..."
                        className="w-full px-2 py-1 rounded-md border border-stone-200 text-[11px]"
                      />
                      <div className="max-h-36 overflow-y-auto space-y-1">
                        {resourceMatch.internalCases
                          .filter((c) => {
                            if (!internalSearch.trim()) return true;
                            const q = internalSearch.trim().toLowerCase();
                            return (
                              c.title.toLowerCase().includes(q) ||
                              c.tags.toLowerCase().includes(q) ||
                              c.category.toLowerCase().includes(q)
                            );
                          })
                          .map((c) => {
                            const picked = demand.selectedInternalCaseIds.includes(c.id);
                            return (
                              <label
                                key={c.id}
                                className={`flex items-start gap-2 p-1.5 rounded-lg border cursor-pointer text-[11px] transition-colors ${
                                  picked
                                    ? 'bg-amber-50 border-amber-300 text-amber-950'
                                    : 'bg-stone-50/70 border-stone-200/80 text-stone-700 hover:bg-amber-50/40'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={picked}
                                  onChange={() => {
                                    markManualField('internalCases');
                                    setDemand((prev) => ({
                                      ...prev,
                                      selectedInternalCaseIds: picked
                                        ? prev.selectedInternalCaseIds.filter((x) => x !== c.id)
                                        : [...prev.selectedInternalCaseIds, c.id].slice(0, 12),
                                    }));
                                  }}
                                  className="mt-0.5 accent-amber-800"
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-semibold truncate">{c.title}</span>
                                    {c.recommended && (
                                      <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[9px] font-bold">
                                        相近推荐
                                      </span>
                                    )}
                                  </div>
                                  {c.matchedKeywords.length > 0 && (
                                    <div className="text-[10px] text-amber-800/80 mt-0.5">
                                      匹配：{c.matchedKeywords.join('、')}
                                    </div>
                                  )}
                                </div>
                              </label>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 2. 外部借鉴库创意：自动匹配相近灵感 + 可扩展勾选其他方案 */}
              <div className="p-3 rounded-xl bg-sky-50/60 border border-sky-200 space-y-2">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={demand.useExternalReference}
                    onChange={(e) =>
                      setDemand({ ...demand, useExternalReference: e.target.checked })
                    }
                    className="mt-0.5 accent-[#183325]"
                  />
                  <div className="text-[11px] text-sky-950 leading-relaxed flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <strong>融合外部借鉴库创意</strong>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white text-sky-800 border border-sky-200 font-bold">
                        已选 {demand.selectedExternalRefIds.length} / {resourceMatch.externalReferences.length}
                      </span>
                    </div>
                    <span className="text-sky-900/80">
                      自动匹配相近外部灵感，并改造成本园现有场地可落地环节
                    </span>
                  </div>
                </label>

                {demand.useExternalReference && resourceMatch.externalReferences.length > 0 && (
                  <div className="pt-1.5 border-t border-sky-200/70 space-y-2">
                    {demand.selectedExternalRefIds.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {demand.selectedExternalRefIds.map((id) => {
                          const found = resourceMatch.externalReferences.find((e) => e.id === id);
                          if (!found) return null;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => {
                                markManualField('externalRefs');
                                setDemand((prev) => ({
                                  ...prev,
                                  selectedExternalRefIds: prev.selectedExternalRefIds.filter(
                                    (x) => x !== id
                                  ),
                                }));
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-800 text-white text-[10px] font-semibold max-w-full"
                              title="点击取消勾选"
                            >
                              <span className="truncate max-w-[180px]">{found.title}</span>
                              <span>×</span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-[10px] text-sky-900/75">
                        {demand.prompt.trim()
                          ? '当前外部库暂无高度相近灵感（已避免强行套用无关方案），可展开手动勾选'
                          : '输入需求后将自动筛选相近外部创意，也可手动勾选'}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setShowExternalPicker((prev) => !prev)}
                        className="inline-flex items-center gap-1 font-bold text-sky-900 hover:text-sky-950"
                      >
                        {showExternalPicker ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {showExternalPicker ? '收起外部灵感列表' : '勾选 / 切换其他外部方案'}
                        </span>
                      </button>
                      {demand.selectedExternalRefIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            markManualField('externalRefs');
                            setDemand((prev) => ({ ...prev, selectedExternalRefIds: [] }));
                          }}
                          className="text-[10px] text-stone-500 hover:text-stone-800"
                        >
                          清除已选
                        </button>
                      )}
                    </div>

                    {showExternalPicker && (
                      <div className="bg-white rounded-xl border border-sky-200 p-2 space-y-2">
                        <input
                          type="text"
                          value={externalSearch}
                          onChange={(e) => setExternalSearch(e.target.value)}
                          placeholder="搜索外部参考标题或标签..."
                          className="w-full px-2 py-1 rounded-md border border-stone-200 text-[11px]"
                        />
                        <div className="max-h-36 overflow-y-auto space-y-1">
                          {resourceMatch.externalReferences
                            .filter((item) => {
                              if (!externalSearch.trim()) return true;
                              const q = externalSearch.trim().toLowerCase();
                              return (
                                item.title.toLowerCase().includes(q) ||
                                item.tags.toLowerCase().includes(q) ||
                                item.category.toLowerCase().includes(q)
                              );
                            })
                            .map((item) => {
                              const picked = demand.selectedExternalRefIds.includes(item.id);
                              return (
                                <label
                                  key={item.id}
                                  className={`flex items-start gap-2 p-1.5 rounded-lg border cursor-pointer text-[11px] transition-colors ${
                                    picked
                                      ? 'bg-sky-50 border-sky-300 text-sky-950'
                                      : 'bg-stone-50/70 border-stone-200/80 text-stone-700 hover:bg-sky-50/40'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={picked}
                                    onChange={() => {
                                      markManualField('externalRefs');
                                      setDemand((prev) => ({
                                        ...prev,
                                        selectedExternalRefIds: picked
                                          ? prev.selectedExternalRefIds.filter((x) => x !== item.id)
                                          : [...prev.selectedExternalRefIds, item.id].slice(0, 10),
                                      }));
                                    }}
                                    className="mt-0.5 accent-sky-800"
                                  />
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-semibold truncate">{item.title}</span>
                                      {item.recommended && (
                                        <span className="px-1.5 py-0.2 rounded bg-sky-100 text-sky-800 text-[9px] font-bold">
                                          相近推荐
                                        </span>
                                      )}
                                    </div>
                                    {item.matchedKeywords.length > 0 && (
                                      <div className="text-[10px] text-sky-800/80 mt-0.5">
                                        匹配：{item.matchedKeywords.join('、')}
                                      </div>
                                    )}
                                  </div>
                                </label>
                              );
                            })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 3. 仓库现有材料：自动匹配在库道具 + 可扩展挑选其他材料 */}
              <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-2.5">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={demand.useWarehouseMaterials}
                    onChange={(e) =>
                      setDemand({ ...demand, useWarehouseMaterials: e.target.checked })
                    }
                    className="mt-0.5 accent-[#183325]"
                  />
                  <div className="text-[11px] text-emerald-950 leading-relaxed flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <strong>优先引用仓库现有材料</strong>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white text-emerald-800 border border-emerald-200 font-bold">
                        已选 {demand.selectedWarehouseMaterials.length} / 现存 {warehouseMaterials.length} 种
                      </span>
                    </div>
                    <span className="text-emerald-900/80">
                      按识别需求自动勾选在库道具、耗材与厨具，也可展开补充勾选其他物料
                    </span>
                  </div>
                </label>

                {demand.useWarehouseMaterials && warehouseMaterials.length > 0 && (
                  <div className="pt-2 border-t border-emerald-200/70 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setShowMaterialPicker((prev) => !prev)}
                        className="inline-flex items-center gap-1 font-bold text-[#27563c] hover:text-[#183325]"
                      >
                        <PackageCheck className="w-3.5 h-3.5" />
                        <span>
                          {showMaterialPicker
                            ? '收起仓库材料挑选'
                            : `勾选 / 补充其他仓库材料${
                                demand.selectedWarehouseMaterials.length > 0
                                  ? `（已选 ${demand.selectedWarehouseMaterials.length} 项）`
                                  : ''
                              }`}
                        </span>
                      </button>
                      {demand.selectedWarehouseMaterials.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            markManualField('warehouseMaterials');
                            setDemand({ ...demand, selectedWarehouseMaterials: [] });
                          }}
                          className="text-[10px] text-stone-500 hover:text-stone-800"
                        >
                          清除已选
                        </button>
                      )}
                    </div>

                    {demand.selectedWarehouseMaterials.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {demand.selectedWarehouseMaterials.map((name) => (
                          <button
                            key={name}
                            type="button"
                            onClick={() => {
                              markManualField('warehouseMaterials');
                              setDemand({
                                ...demand,
                                selectedWarehouseMaterials:
                                  demand.selectedWarehouseMaterials.filter((x) => x !== name),
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#183325] text-white text-[10px] font-semibold"
                            title="点击取消引用"
                          >
                            <span>{name}</span>
                            <span>×</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {showMaterialPicker && (
                      <div className="bg-white rounded-xl border border-emerald-200 p-2.5 space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {[
                            { key: 'all' as const, label: '全部' },
                            { key: 'craft' as const, label: '手工/研学' },
                            { key: 'food' as const, label: '食育/厨具' },
                          ].map((tab) => (
                            <button
                              key={tab.key}
                              type="button"
                              onClick={() => setMaterialFilter(tab.key)}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                materialFilter === tab.key
                                  ? 'bg-[#183325] text-white border-[#183325]'
                                  : 'bg-stone-50 text-stone-600 border-stone-200'
                              }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                          <input
                            type="text"
                            value={materialSearch}
                            onChange={(e) => setMaterialSearch(e.target.value)}
                            placeholder="搜材料或库区..."
                            className="flex-1 min-w-[90px] px-2 py-0.5 rounded-md border border-stone-200 text-[11px]"
                          />
                        </div>

                        <div className="max-h-36 overflow-y-auto flex flex-wrap gap-1.5 pt-0.5">
                          {resourceMatch.warehouseMaterials
                            .filter((m) => {
                              if (
                                materialFilter !== 'all' &&
                                classifyWarehouseMaterial(m) !== materialFilter
                              ) {
                                return false;
                              }
                              if (materialSearch.trim()) {
                                const q = materialSearch.trim().toLowerCase();
                                return (
                                  m.name.toLowerCase().includes(q) ||
                                  m.zone.toLowerCase().includes(q) ||
                                  m.category.toLowerCase().includes(q)
                                );
                              }
                              return true;
                            })
                            .slice(0, 60)
                            .map((m, idx) => {
                              const picked = demand.selectedWarehouseMaterials.includes(m.name);
                              return (
                                <button
                                  key={`${m.name}-${m.zone}-${idx}`}
                                  type="button"
                                  onClick={() => {
                                    markManualField('warehouseMaterials');
                                    setDemand({
                                      ...demand,
                                      selectedWarehouseMaterials: picked
                                        ? demand.selectedWarehouseMaterials.filter(
                                            (x) => x !== m.name
                                          )
                                        : [
                                            ...demand.selectedWarehouseMaterials,
                                            m.name,
                                          ].slice(0, 20),
                                    });
                                  }}
                                  className={`px-2 py-1 rounded-lg border text-[10px] font-semibold transition-colors ${
                                    picked
                                      ? 'bg-[#27563c] text-white border-[#27563c]'
                                      : m.recommended
                                      ? 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                                      : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-emerald-50'
                                  }`}
                                  title={`${m.zone} · 现存 ${m.quantity}${m.unit}${m.recommended ? ' · 相近推荐' : ''}`}
                                >
                                  {m.recommended && !picked ? '★ ' : ''}
                                  {m.name}（{m.quantity}
                                  {m.unit}）
                                </button>
                              );
                            })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={generating}
              className="w-full py-2.5 rounded-xl bg-[#183325] hover:bg-[#234935] text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              <Sparkles className={`w-4 h-4 ${generating ? 'animate-spin' : ''}`} />
              <span>{generating ? '正在结合知识库生成落地方案…' : '立即生成可落地线路方案'}</span>
            </button>
          </form>

          {/* 右侧：方案展示与公文导出 */}
          <div className="lg:col-span-8 space-y-4">
            {!currentPlan ? (
              <div className="bg-white rounded-2xl border border-stone-200 p-6 sm:p-8 space-y-6">
                <div className="text-center space-y-2.5 max-w-lg mx-auto pt-2">
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200/80 flex items-center justify-center">
                    <Sparkles className="w-6 h-6" />
                  </div>
                  <h3 className="text-base font-extrabold text-stone-900">
                    等待接收研学需求 · AI 策划引擎已就绪
                  </h3>
                  <p className="text-xs text-stone-500 leading-relaxed">
                    直接在左侧粘贴客户沟通记录或简要需求，系统会自动解析受众、人数、时长与注意事项，并联动园区实景场地与历史经验生成可直接落地的方案。
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 space-y-1.5">
                    <div className="font-extrabold text-stone-900 flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-[#183325] text-white text-[11px] flex items-center justify-center">
                        1
                      </span>
                      <span>智能识别需求</span>
                    </div>
                    <p className="text-[11px] text-stone-500 leading-relaxed">
                      粘贴文字自动提取受众、人数、时长、排期与安全/雨天限制，省去重复填写。
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200/80 space-y-1.5">
                    <div className="font-extrabold text-emerald-950 flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-emerald-700 text-white text-[11px] flex items-center justify-center">
                        2
                      </span>
                      <span>园区实景落地</span>
                    </div>
                    <p className="text-[11px] text-emerald-900/80 leading-relaxed">
                      严格依据园区现有场地、承载人数与空间动线编排时间轴，杜绝路线折返与虚构场地。
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-amber-50/60 border border-amber-200/80 space-y-1.5">
                    <div className="font-extrabold text-amber-950 flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-amber-700 text-white text-[11px] flex items-center justify-center">
                        3
                      </span>
                      <span>公文导出与沉淀</span>
                    </div>
                    <p className="text-[11px] text-amber-900/80 leading-relaxed">
                      支持国标 A4 公文预览、Word 导出与打印，优质方案可一键反哺到内部案例库。
                    </p>
                  </div>
                </div>

                <div className="pt-4 border-t border-stone-100 flex flex-wrap items-center justify-between gap-3 text-[11px] text-stone-500">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                      园区实景设施 {counts.park_resource} 条
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                      内部案例经验 {counts.internal_case} 条
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-sky-50 text-sky-800 border border-sky-200 font-semibold">
                      外部借鉴库 {counts.external_reference} 条
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-violet-50 text-violet-800 border border-violet-200 font-semibold">
                      成本报价知识 {counts.cost_pricing} 条
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-emerald-50/70 text-emerald-800 border border-emerald-200 font-semibold">
                      仓库在库材料 {warehouseMaterials.length} 种
                    </span>
                    {parkMap && (
                      <span className="px-2.5 py-1 rounded-full bg-stone-100 text-stone-700 border border-stone-200 font-semibold">
                        已绑定园区地图 {parkMap.zones.length} 个分区
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setMainTab('knowledge')}
                    className="text-[#27563c] hover:text-[#183325] font-bold hover:underline"
                  >
                    管理 / 补充知识库 →
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {/* 顶部操作与双版本切换栏 */}
                <div className="bg-white rounded-2xl border border-stone-200 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    {/* 版本切换：客户版 vs 工作人员执行版 */}
                    <div className="inline-flex rounded-xl border border-stone-200 p-1 bg-stone-50 text-xs">
                      <button
                        type="button"
                        onClick={() => setPlanVariant('client')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition-colors ${
                          planVariant === 'client'
                            ? 'bg-[#183325] text-white shadow-2xs'
                            : 'text-stone-600 hover:text-stone-900'
                        }`}
                      >
                        <Users className="w-3.5 h-3.5" />
                        <span>客户版方案（给客户看）</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPlanVariant('staff')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition-colors ${
                          planVariant === 'staff'
                            ? 'bg-amber-700 text-white shadow-2xs'
                            : 'text-stone-600 hover:text-stone-900'
                        }`}
                      >
                        <ClipboardList className="w-3.5 h-3.5" />
                        <span>工作人员执行版（含物资+成本）</span>
                      </button>
                    </div>

                    {/* 视图切换：卡片总览 vs A4 公文预览 vs 现场带队视图 */}
                    <div className="inline-flex rounded-xl border border-stone-200 p-1 bg-stone-50 text-xs">
                      <button
                        type="button"
                        onClick={() => setPreviewMode('structured')}
                        className={`px-3 py-1.5 rounded-lg font-bold transition-colors ${
                          previewMode === 'structured'
                            ? 'bg-white text-stone-900 shadow-2xs'
                            : 'text-stone-500'
                        }`}
                      >
                        卡片总览
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewMode('official')}
                        className={`px-3 py-1.5 rounded-lg font-bold transition-colors ${
                          previewMode === 'official'
                            ? 'bg-white text-[#183325] shadow-2xs'
                            : 'text-stone-500'
                        }`}
                      >
                        A4 公文排版预览
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewMode('field')}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-bold transition-colors ${
                          previewMode === 'field'
                            ? 'bg-emerald-700 text-white shadow-2xs'
                            : 'text-stone-600 hover:text-stone-900'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        <span>现场带队视图</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100">
                    <span className="text-[11px] text-stone-500">
                      {planVariant === 'client'
                        ? '当前预览「客户版」：仅展示线路亮点、时间轴、备选方案与对外参考报价（已隐藏内部采购与成本）。'
                        : '当前预览「工作人员执行版」：包含执行分工、现场物资配置清单、预估成本明细与毛利测算。'}
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                          savingRoute
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : routeDirty
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {!savingRoute && !routeDirty && <Check className="w-3 h-3" />}
                        <span>
                          {savingRoute
                            ? '自动保存中…'
                            : routeDirty
                              ? '路线待自动同步'
                              : routeLastSavedAt
                                ? `已自动保存 ${routeLastSavedAt}`
                                : '已就绪（自动保存）'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleSavePlanToKnowledge()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                        沉淀案例
                      </button>
                      <button
                        type="button"
                        disabled={generatingPoster}
                        onClick={() => void handleGenerateWechatPoster()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-bold disabled:opacity-50"
                        title="生成适合发微信群的竖版高清行程与路线长图"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>{generatingPoster ? '长图合成中…' : '微信长图'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleOpenPushScheduleModal}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-900 text-xs font-bold"
                        title="将方案时间轴与物资清单一键写入排期执行日历"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" />
                        <span>转入排期</span>
                      </button>
                      <button
                        type="button"
                        disabled={exportingDoc}
                        onClick={() => void handlePrintPlan(currentPlan, planVariant)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-bold disabled:opacity-50"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        打印 / PDF
                      </button>
                      <button
                        type="button"
                        disabled={exportingDoc}
                        onClick={() => void handleExportWord(currentPlan, 'client')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#183325] hover:bg-[#234935] text-white text-xs font-bold disabled:opacity-50"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        导出客户版 Word
                      </button>
                      <button
                        type="button"
                        disabled={exportingDoc}
                        onClick={() => void handleExportWord(currentPlan, 'staff')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold disabled:opacity-50"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        导出执行版 Word
                      </button>
                    </div>
                  </div>
                </div>

                {previewMode === 'official' ? (
                  <div className="bg-stone-200/70 rounded-2xl p-4 sm:p-6 overflow-x-auto">
                    <div className="text-[11px] text-stone-600 mb-3 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        当前公文版本：{planVariant === 'client' ? '客户版方案' : '工作人员内部执行与成本手册'} · A4 国标排版（上3.7cm/下3.5cm/左2.8cm/右2.6cm）
                      </span>
                    </div>
                    <div
                      className="bg-white shadow-xl mx-auto border border-stone-300"
                      style={{
                        width: '210mm',
                        minHeight: '297mm',
                        padding: '3.7cm 2.6cm 3.5cm 2.8cm',
                      }}
                      dangerouslySetInnerHTML={{
                        __html: renderOfficialDocHtml(
                          {
                            ...currentPlan,
                            ...(officialMapPreviewUrl
                              ? { routeMapImageDataUrl: officialMapPreviewUrl }
                              : {}),
                            ...(officialRainyMapPreviewUrl
                              ? { rainyRouteMapImageDataUrl: officialRainyMapPreviewUrl }
                              : {}),
                          },
                          false,
                          planVariant
                        ),
                      }}
                    />
                  </div>
                ) : previewMode === 'field' ? (
                  /* ==================== 现场带队只读视图（防误触，手机友好） ==================== */
                  <div className="space-y-4">
                    <section className="bg-white rounded-2xl border border-emerald-200 p-4 sm:p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-bold mb-1">
                            <Smartphone className="w-3 h-3" />
                            <span>现场带队只读模式（防误触）</span>
                          </span>
                          <h3 className="text-base sm:text-lg font-extrabold text-stone-900">
                            {currentPlan.docTitle}
                          </h3>
                          <p className="text-xs text-stone-500 mt-0.5">
                            {currentPlan.meta.audience} · {currentPlan.meta.peopleCount}人 ·{' '}
                            {currentPlan.meta.totalDuration}
                          </p>
                        </div>

                        {parkMap?.imageDataUrl && (
                          <div className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-0.5 text-xs">
                            <button
                              type="button"
                              onClick={() => handleRouteLayerChange('sunny')}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-bold ${
                                routeLayer === 'sunny'
                                  ? 'bg-amber-500 text-white'
                                  : 'text-stone-600'
                              }`}
                            >
                              <Sun className="w-3.5 h-3.5" />
                              <span>晴天主线</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRouteLayerChange('rainy')}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-bold ${
                                routeLayer === 'rainy'
                                  ? 'bg-sky-600 text-white'
                                  : 'text-stone-600'
                              }`}
                            >
                              <CloudRain className="w-3.5 h-3.5" />
                              <span>雨天室内线</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {((routeLayer === 'rainy' && officialRainyMapPreviewUrl) ||
                        officialMapPreviewUrl) && (
                        <div className="rounded-xl border border-stone-200 overflow-hidden bg-stone-50">
                          <img
                            src={
                              routeLayer === 'rainy' && officialRainyMapPreviewUrl
                                ? officialRainyMapPreviewUrl
                                : officialMapPreviewUrl
                            }
                            alt="现场带队路线图"
                            onClick={() =>
                              setLightboxImage(
                                routeLayer === 'rainy' && officialRainyMapPreviewUrl
                                  ? officialRainyMapPreviewUrl
                                  : officialMapPreviewUrl
                              )
                            }
                            className="w-full h-auto cursor-zoom-in block"
                          />
                          <div className="px-3 py-1.5 text-[11px] text-stone-500 bg-white border-t border-stone-100 flex items-center justify-between">
                            <span>点击路线图可全屏放大查看细节</span>
                            <span>{routeLayer === 'rainy' ? '当前：雨天室内线' : '当前：晴天主线'}</span>
                          </div>
                        </div>
                      )}
                    </section>

                    <section className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 space-y-3">
                      <h4 className="text-sm font-extrabold text-stone-900 flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-emerald-700" />
                        <span>现场带队时间轴（按顺序推进）</span>
                      </h4>
                      <div className="space-y-2.5">
                        {(currentPlan.schedule || []).map((step, idx) => (
                          <div
                            key={`${step.timeRange}-${idx}`}
                            className="p-3 rounded-xl border border-stone-200 bg-stone-50/70 space-y-1 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-extrabold text-stone-900">
                                {idx + 1}. {step.timeRange} · {step.activityName}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                                📍 {step.location}（{step.duration}）
                              </span>
                            </div>
                            <p className="text-stone-600 leading-relaxed">{step.goalAndContent}</p>
                            {step.supportNotes && (
                              <p className="text-[11px] text-amber-800 bg-amber-50/80 px-2 py-1 rounded border border-amber-200/70">
                                💡 带队要点：{step.supportNotes}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </section>

                    {currentPlan.materials && currentPlan.materials.length > 0 && (
                      <section className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 space-y-3">
                        <div className="flex items-center justify-between">
                          <h4 className="text-sm font-extrabold text-stone-900 flex items-center gap-1.5">
                            <PackageCheck className="w-4 h-4 text-emerald-700" />
                            <span>现场物资领用与清点勾选</span>
                          </h4>
                          <span className="text-xs font-bold text-emerald-700">
                            已清点{' '}
                            {
                              currentPlan.materials.filter(
                                (m, idx) => checkedMaterials[`${m.name}-${idx}`]
                              ).length
                            }{' '}
                            / {currentPlan.materials.length}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {currentPlan.materials.map((m, idx) => {
                            const key = `${m.name}-${idx}`;
                            const checked = Boolean(checkedMaterials[key]);
                            return (
                              <label
                                key={key}
                                className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                                  checked
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                                    : 'bg-stone-50/70 border-stone-200 text-stone-800'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    setCheckedMaterials((prev) => ({
                                      ...prev,
                                      [key]: e.target.checked,
                                    }))
                                  }
                                  className="mt-0.5 rounded border-stone-300 text-emerald-700"
                                />
                                <div className="min-w-0">
                                  <div className={`font-bold ${checked ? 'line-through opacity-75' : ''}`}>
                                    {m.name} × {m.qty}
                                  </div>
                                  {m.note && (
                                    <div className="text-[11px] text-stone-500">{m.note}</div>
                                  )}
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </section>
                    )}

                    {(currentPlan.safetyPlan?.length > 0 || (currentPlan.backupPlan?.length ?? 0) > 0) && (
                      <section className="bg-amber-50/60 rounded-2xl border border-amber-200 p-4 space-y-2 text-xs">
                        <div className="font-extrabold text-amber-950 flex items-center gap-1.5">
                          <ShieldAlert className="w-4 h-4 text-amber-700" />
                          <span>安全防线与雨天应急提示</span>
                        </div>
                        <ul className="space-y-1 text-amber-950/90 list-disc pl-4">
                          {(currentPlan.safetyPlan || []).map((s, i) => (
                            <li key={`sf-${i}`}>{s}</li>
                          ))}
                          {(currentPlan.backupPlan || []).map((b, i) => (
                            <li key={`bk-${i}`}>雨天备选：{b}</li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </div>
                ) : planVariant === 'client' ? (
                  /* ==================== 客户版卡片视图 ==================== */
                  <div className="space-y-4">
                    <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <span className="inline-block px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-bold mb-1.5">
                            客户展示版 · {currentPlan.generationMode === 'openai' ? 'AI 定制策划' : '智能知识库策划'}
                          </span>
                          <h3 className="text-lg font-extrabold text-stone-900">
                            {currentPlan.docTitle}
                          </h3>
                          <p className="text-xs text-stone-500 mt-1">{currentPlan.subtitle}</p>
                        </div>
                      </div>

                      {/* 对外参考报价卡（仅对外报价，不露内部成本） */}
                      {currentPlan.pricingEstimate && currentPlan.pricingEstimate.suggestedPricePerPerson > 0 && (
                        <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                              <Coins className="w-4 h-4 text-emerald-700" />
                              <span>对外参考报价</span>
                            </div>
                            <p className="text-xs text-emerald-900/85">
                              费用包含：{currentPlan.pricingEstimate.clientPriceIncludes}
                            </p>
                          </div>
                          <div className="flex items-baseline gap-4 shrink-0 bg-white px-3.5 py-2 rounded-xl border border-emerald-200">
                            <div>
                              <div className="text-[10px] text-stone-500">人均参考价</div>
                              <div className="text-lg font-black text-[#183325] tabular-nums">
                                ¥{currentPlan.pricingEstimate.suggestedPricePerPerson}
                                <span className="text-xs font-semibold text-stone-500">/人</span>
                              </div>
                            </div>
                            <div className="border-l border-stone-200 pl-3">
                              <div className="text-[10px] text-stone-500">
                                团队参考总价（{currentPlan.meta.peopleCount}人）
                              </div>
                              <div className="text-base font-extrabold text-stone-900 tabular-nums">
                                ¥{currentPlan.pricingEstimate.suggestedTotalPrice}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </section>

                    {/* 园区路线点位与走向标注（客户版） */}
                    {parkMap?.imageDataUrl ? (
                      renderPlanMapRouteEditor()
                    ) : (
                      <div className="bg-white rounded-2xl border border-dashed border-emerald-200 p-4 flex items-center justify-between gap-3 text-xs">
                        <span className="text-stone-600">
                          上传园区平面图后，系统可直接在地图上为您自动标出活动点位、时间与箭头走向。
                        </span>
                        <button
                          type="button"
                          onClick={() => openParkMapModal('pins')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold hover:bg-emerald-100 shrink-0"
                        >
                          去上传园区地图 →
                        </button>
                      </div>
                    )}

                    {/* 活动实施时间轴与园区落地安排 */}
                    {renderTimelineSection(false)}

                    {/* 备选方案与天气预案 */}
                    <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-3">
                      <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
                        <ShieldAlert className="w-4 h-4 text-sky-600" />
                        <span>备选方案与天气/安全保障</span>
                      </div>
                      <ul className="space-y-2 text-xs text-stone-700">
                        {(currentPlan.backupPlan && currentPlan.backupPlan.length > 0
                          ? currentPlan.backupPlan
                          : [
                              '如遇降雨或高温天气，整体转场至园区室内工坊与稻田餐厅开展备选课程，保障活动体验不受影响。',
                            ]
                        ).map((b, i) => (
                          <li
                            key={i}
                            className="p-2.5 rounded-xl bg-sky-50/50 border border-sky-100 leading-relaxed"
                          >
                            {i + 1}. {b}
                          </li>
                        ))}
                      </ul>
                    </section>
                  </div>
                ) : (
                  /* ==================== 工作人员执行版卡片视图 ==================== */
                  <div className="space-y-4">
                    {/* 标题与园区落地核查 */}
                    <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[11px] font-bold mb-1.5">
                            工作人员内部执行版 · 含物资清单与成本测算
                          </span>
                          <h3 className="text-lg font-extrabold text-stone-900">
                            {currentPlan.docTitle}
                          </h3>
                          <p className="text-xs text-stone-500 mt-1">{currentPlan.subtitle}</p>
                        </div>
                      </div>

                      {/* 园区落地核验 */}
                      {currentPlan.landingChecks.length > 0 && (
                        <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1.5">
                          <div className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                            <span>园区实景落地核验</span>
                          </div>
                          {currentPlan.landingChecks.map((chk, i) => (
                            <div key={i} className="text-xs text-emerald-900 pl-5">
                              • {chk}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* 知识来源分离标注 */}
                      {currentPlan.knowledgeSources.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-xs font-bold text-stone-700">知识依据与内外隔离改造说明</div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {currentPlan.knowledgeSources.map((src, i) => {
                              const m = SCOPE_META[src.scope] || SCOPE_META.internal_case;
                              return (
                                <div
                                  key={`${src.id}-${i}`}
                                  className={`p-3 rounded-xl border text-xs space-y-1 ${m.colorClass}`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <strong className="truncate">{src.title}</strong>
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/80 font-bold flex-shrink-0">
                                      {m.shortLabel}
                                    </span>
                                  </div>
                                  <div className="text-[11px] opacity-90">{src.adaptationNote}</div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </section>

                    {/* 预估成本与对外报价测算卡 */}
                    {currentPlan.pricingEstimate && (
                      <section className="bg-white rounded-2xl border border-violet-200 p-5 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
                            <Coins className="w-4 h-4 text-violet-700" />
                            <span>预估成本与对外售价测算</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setMainTab('knowledge');
                              setActiveScope('cost_pricing');
                            }}
                            className="text-[11px] font-bold text-violet-700 hover:text-violet-900 hover:underline"
                          >
                            补充 / 喂养最新成本报价知识 →
                          </button>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                          <div className="p-3 rounded-xl bg-stone-50 border border-stone-200">
                            <div className="text-[10px] text-stone-500">预估人均成本</div>
                            <div className="text-lg font-black text-stone-900 tabular-nums mt-0.5">
                              ¥{currentPlan.pricingEstimate.perPersonCost}
                            </div>
                          </div>
                          <div className="p-3 rounded-xl bg-stone-50 border border-stone-200">
                            <div className="text-[10px] text-stone-500">预估团队总成本</div>
                            <div className="text-lg font-black text-stone-900 tabular-nums mt-0.5">
                              ¥{currentPlan.pricingEstimate.totalCost}
                            </div>
                          </div>
                          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                            <div className="text-[10px] text-emerald-800">建议对外人均售价</div>
                            <div className="text-lg font-black text-[#183325] tabular-nums mt-0.5">
                              ¥{currentPlan.pricingEstimate.suggestedPricePerPerson}
                            </div>
                          </div>
                          <div className="p-3 rounded-xl bg-violet-50 border border-violet-200">
                            <div className="text-[10px] text-violet-800">建议总售价 / 毛利</div>
                            <div className="text-base font-black text-violet-950 tabular-nums mt-0.5">
                              ¥{currentPlan.pricingEstimate.suggestedTotalPrice}
                            </div>
                            <div className="text-[10px] text-violet-700 mt-0.5">
                              {currentPlan.pricingEstimate.grossMarginHint}
                            </div>
                          </div>
                        </div>

                        {currentPlan.pricingEstimate.costBreakdown.length > 0 && (
                          <div className="overflow-x-auto rounded-xl border border-stone-200">
                            <table className="w-full text-xs text-left">
                              <thead className="bg-stone-50 text-stone-600 border-b border-stone-200">
                                <tr>
                                  <th className="px-3 py-2 font-bold">成本项目</th>
                                  <th className="px-3 py-2 font-bold">单价/口径</th>
                                  <th className="px-3 py-2 font-bold">数量</th>
                                  <th className="px-3 py-2 font-bold text-right">小计</th>
                                  <th className="px-3 py-2 font-bold">参考依据</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-stone-100">
                                {currentPlan.pricingEstimate.costBreakdown.map((c, idx) => (
                                  <tr key={idx} className="hover:bg-stone-50/70">
                                    <td className="px-3 py-2 font-semibold text-stone-900">{c.item}</td>
                                    <td className="px-3 py-2 text-stone-600">{c.unitPrice}</td>
                                    <td className="px-3 py-2 text-stone-600">{c.qty}</td>
                                    <td className="px-3 py-2 font-mono font-bold text-stone-900 text-right">
                                      ¥{c.subtotal}
                                    </td>
                                    <td className="px-3 py-2 text-stone-500">{c.source}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        <p className="text-[11px] text-stone-500">
                          {currentPlan.pricingEstimate.pricingNotes}
                        </p>
                      </section>
                    )}

                    {/* 工作人员执行要点与分工 */}
                    {currentPlan.staffExecutionNotes && currentPlan.staffExecutionNotes.length > 0 && (
                      <section className="bg-white rounded-2xl border border-amber-200 p-5 space-y-3">
                        <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
                          <ClipboardList className="w-4 h-4 text-amber-700" />
                          <span>工作人员现场执行与分工要点</span>
                        </div>
                        <ul className="space-y-2 text-xs text-stone-700">
                          {currentPlan.staffExecutionNotes.map((n, i) => (
                            <li
                              key={i}
                              className="p-2.5 rounded-xl bg-amber-50/50 border border-amber-100 leading-relaxed"
                            >
                              {i + 1}. {n}
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}

                    {/* 园区路线点位与走向标注（工作人员执行版） */}
                    {parkMap?.imageDataUrl && renderPlanMapRouteEditor()}

                    {/* 实施时间轴 */}
                    {renderTimelineSection(true)}

                    {/* 物资清单与安全预案 */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-3">
                        <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
                          <PackageCheck className="w-4 h-4 text-amber-600" />
                          <span>现场物资与教具配置清单</span>
                        </div>
                        <div className="space-y-2 text-xs">
                          {currentPlan.materials.map((m, i) => (
                            <div
                              key={i}
                              className="p-2.5 rounded-xl bg-stone-50 border border-stone-100 flex items-center justify-between gap-2"
                            >
                              <div>
                                <div className="font-bold text-stone-900">{m.name}</div>
                                <div className="text-[11px] text-stone-400">{m.note}</div>
                              </div>
                              <span className="font-mono font-bold text-[#183325] whitespace-nowrap">
                                {m.qty}
                              </span>
                            </div>
                          ))}
                        </div>
                      </section>

                      <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-3">
                        <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
                          <ShieldAlert className="w-4 h-4 text-red-600" />
                          <span>安全防控与应急预案</span>
                        </div>
                        <ul className="space-y-2 text-xs text-stone-700">
                          {currentPlan.safetyPlan.map((s, i) => (
                            <li
                              key={i}
                              className="p-2.5 rounded-xl bg-red-50/40 border border-red-100 leading-relaxed"
                            >
                              {i + 1}. {s}
                            </li>
                          ))}
                        </ul>
                      </section>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 2: 内外分离知识库 ==================== */}
      {mainTab === 'knowledge' && (
        <div className="space-y-4">
          {/* 分区选择（四区隔离） */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {(['park_resource', 'internal_case', 'external_reference', 'cost_pricing'] as KnowledgeScope[]).map(
              (sc) => {
                const m = SCOPE_META[sc];
                const Icon = m.icon;
                const active = activeScope === sc;
                return (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setActiveScope(sc)}
                    className={`text-left px-4 py-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                      active
                        ? 'bg-white border-[#183325] ring-1 ring-[#183325] shadow-sm'
                        : 'bg-white border-stone-200 hover:border-stone-400'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <Icon className="w-4 h-4 text-[#183325] flex-shrink-0" />
                        <span className="text-sm font-extrabold text-stone-900 truncate">
                          {m.shortLabel}
                        </span>
                      </div>
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${m.colorClass}`}
                      >
                        {m.badge}
                      </span>
                    </div>
                    <strong className="text-2xl font-black text-stone-900 tabular-nums flex-shrink-0">
                      {counts[sc]}
                    </strong>
                  </button>
                );
              }
            )}
          </div>

          {/* 统一按钮工作栏：分区说明 + 搜索 + 全部录入/导入动作 */}
          <div className="bg-white rounded-2xl border border-stone-200 p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* 搜索框 */}
              <div className="flex items-center gap-2 flex-1">
                <input
                  type="text"
                  value={knowledgeQuery}
                  onChange={(e) => setKnowledgeQuery(e.target.value)}
                  placeholder={`在「${scopeInfo.shortLabel}」中搜索…`}
                  className="w-full max-w-xs px-3 py-1.5 rounded-xl bg-stone-50 border border-stone-200 text-xs focus:outline-none focus:border-[#183325]"
                />
                <button
                  type="button"
                  onClick={() => void loadKnowledge()}
                  className="p-1.5 rounded-xl border border-stone-200 hover:bg-stone-50 text-stone-600"
                  title="刷新"
                >
                  <RefreshCw className={`w-4 h-4 ${knowledgeLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {/* 统一操作按钮工作栏 */}
              {canEdit && (
                <div className="flex flex-wrap items-center gap-2 bg-stone-50 p-1.5 rounded-xl border border-stone-200/80">
                  <button
                    type="button"
                    onClick={() => openParkMapModal('pins')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors"
                    title="上传园区平面图并 AI 自动识别功能分区与空间动线"
                  >
                    <MapIcon className="w-3.5 h-3.5" />
                    <span>园区地图识别</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      openSocialModal(activeScope === 'external_reference' ? 'douyin' : 'xiaohongshu')
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ff2442] hover:bg-[#e01e3a] text-white text-xs font-bold transition-colors"
                    title="支持粘贴小红书或抖音分享链接，一键导入到外部学习库"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>小红书 / 抖音导入</span>
                  </button>

                  <label
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-100 text-stone-700 text-xs font-bold transition-colors ${
                      parsingDocFile ? 'opacity-60 cursor-wait' : 'cursor-pointer'
                    }`}
                    title="支持 .pdf / .docx / .txt / .md，最大 30MB（浏览器本地提取文字）"
                  >
                    {parsingDocFile ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>{parsingDocFile ? '正在解析文档…' : '导入 PDF / Word'}</span>
                    <input
                      type="file"
                      accept=".pdf,.docx,.txt,.md"
                      disabled={parsingDocFile}
                      onChange={(e) => void handleUploadFileToKnowledge(e)}
                      className="hidden"
                    />
                  </label>

                  {activeScope === 'internal_case' && (
                    <button
                      type="button"
                      disabled={syncingSchemes}
                      onClick={() => void handleSyncInternalSchemes()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncingSchemes ? 'animate-spin' : ''}`} />
                      <span>同步方案库</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setIsNewEntry(true);
                      setEditingEntry({
                        scope: activeScope,
                        title: '',
                        category:
                          activeScope === 'park_resource'
                            ? '园区实景场地'
                            : activeScope === 'external_reference'
                            ? '外部借鉴案例'
                            : activeScope === 'cost_pricing'
                            ? '成本与报价标准'
                            : '内部经验案例',
                        tags: '',
                        capacity: '',
                        durationHint: '',
                        seasonHint: '',
                        content: '',
                        sourceName:
                          activeScope === 'external_reference' ? '外部行业资料' : '本园内部记录',
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#183325] hover:bg-[#234935] text-white text-xs font-bold transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>手工录入</span>
                  </button>
                </div>
              )}
            </div>

            <div className="text-[11px] text-stone-500 pt-2 border-t border-stone-100 flex items-center justify-between gap-2">
              <span>{scopeInfo.desc}</span>
            </div>
          </div>

          {/* 已挂载园区地图空间拓扑提示卡（仅在园区实景设施页签展示） */}
          {activeScope === 'park_resource' && parkMap && (
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                {parkMap.imageDataUrl && (
                  <img
                    src={parkMap.imageDataUrl}
                    alt={parkMap.mapName}
                    className="w-20 h-14 object-cover rounded-xl border border-emerald-200 bg-white flex-shrink-0 cursor-pointer"
                    onClick={() => openParkMapModal('pins')}
                  />
                )}
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-950">
                      <Compass className="w-3.5 h-3.5 text-emerald-700" />
                      已生效园区地图：{parkMap.mapName}
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-white text-emerald-800 border border-emerald-200 font-bold">
                      {parkMap.zones.length} 个功能分区 · {parkMap.walkingRoutes.length} 条推荐动线 · {(parkMap.roadEdges || []).length} 条真实道路
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-800/90 line-clamp-2">
                    {parkMap.overallLayoutSummary || 'AI 生成方案时将自动参照园区功能分区、真实道路与相邻动线，杜绝折返与虚构场地。'}
                  </p>
                </div>
              </div>
              {canEdit && (
                <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => openParkMapModal('pins')}
                    className="px-3 py-1.5 rounded-xl bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-bold"
                  >
                    地图打点 / 分区管理
                  </button>
                  <button
                    type="button"
                    onClick={() => openParkMapModal('roads')}
                    className="px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold shadow-xs"
                  >
                    真实道路连接
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 知识列表 */}
          <div className="space-y-3">
            {knowledgeLoading ? (
              <div className="bg-white rounded-2xl border border-stone-200 p-8 space-y-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-16 rounded-xl bg-stone-100 animate-pulse" />
                ))}
              </div>
            ) : scopedItems.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-stone-300 py-14 text-center text-xs text-stone-400">
                当前「{scopeInfo.shortLabel}」暂无条目，可使用上方工作栏「园区地图识别 / 小红书抖音导入 / 导入文档 / 手工录入」添加。
              </div>
            ) : (
              scopedItems.map((entry) => {
                const xhsUrlMatch = `${entry.sourceName} ${entry.content}`.match(
                  /https?:\/\/[^\s"'<>]*(?:xiaohongshu\.com|xhslink\.com)[^\s"'<>]*/i
                );
                const douyinUrlMatch = `${entry.sourceName} ${entry.content}`.match(
                  /https?:\/\/[^\s"'<>]*(?:douyin\.com|iesdouyin\.com)[^\s"'<>]*/i
                );
                const isXhs =
                  entry.sourceName.includes('小红书') ||
                  entry.category.includes('小红书') ||
                  Boolean(xhsUrlMatch);
                const isDouyin =
                  entry.sourceName.includes('抖音') ||
                  entry.category.includes('抖音') ||
                  Boolean(douyinUrlMatch);

                return (
                <div
                  key={entry.id}
                  className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-2.5 ${
                    entry.isActive ? 'border-stone-200' : 'border-stone-200/70 opacity-60 bg-stone-50'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-sm font-extrabold text-stone-900">
                          {entry.title}
                        </strong>
                        {isXhs && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-[#ff2442]/10 text-[#ff2442] border border-[#ff2442]/20">
                            📕 小红书
                          </span>
                        )}
                        {isDouyin && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-stone-900 text-white border border-stone-800">
                            🎵 抖音
                          </span>
                        )}
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${scopeInfo.colorClass}`}
                        >
                          {entry.category}
                        </span>
                        {!entry.isActive && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-stone-200 text-stone-600 font-bold">
                            已停用
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-stone-400">
                        {entry.capacity && <span>承载：{entry.capacity}</span>}
                        {entry.durationHint && <span>时长：{entry.durationHint}</span>}
                        {entry.seasonHint && <span>季节：{entry.seasonHint}</span>}
                        {xhsUrlMatch ? (
                          <a
                            href={xhsUrlMatch[0]}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#ff2442] hover:underline font-semibold"
                          >
                            查看原笔记 <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : douyinUrlMatch ? (
                          <a
                            href={douyinUrlMatch[0]}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-stone-800 hover:underline font-semibold"
                          >
                            查看原视频 <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          entry.sourceName && <span>来源：{entry.sourceName}</span>
                        )}
                      </div>
                    </div>

                    {canEdit && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleToggleEntryActive(entry)}
                          className="p-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100"
                          title={entry.isActive ? '停用' : '启用'}
                        >
                          {entry.isActive ? (
                            <Eye className="w-3.5 h-3.5" />
                          ) : (
                            <EyeOff className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsNewEntry(false);
                            setEditingEntry({ ...entry });
                          }}
                          className="p-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100"
                          title="编辑"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteEntry(entry)}
                          className="p-1.5 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50"
                          title="删除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {(() => {
                    const isLongContent =
                      entry.content.length > 160 || entry.content.split('\n').length > 4;
                    const isExpanded = Boolean(expandedEntryIds[entry.id]);
                    const toggleExpanded = () =>
                      setExpandedEntryIds((prev) => ({
                        ...prev,
                        [entry.id]: !prev[entry.id],
                      }));

                    return (
                      <div className="space-y-1.5">
                        <p
                          onClick={isLongContent && !isExpanded ? toggleExpanded : undefined}
                          title={isLongContent && !isExpanded ? '点击展开完整内容' : undefined}
                          className={`text-xs text-stone-600 leading-relaxed whitespace-pre-line ${
                            isLongContent && !isExpanded
                              ? 'line-clamp-3 cursor-pointer hover:text-stone-800 transition-colors'
                              : ''
                          }`}
                        >
                          {entry.content}
                        </p>
                        {isLongContent && (
                          <button
                            type="button"
                            onClick={toggleExpanded}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-[#27563c] hover:text-[#183325] transition-colors"
                          >
                            {isExpanded ? (
                              <>
                                <ChevronUp className="w-3.5 h-3.5" />
                                <span>收起全文</span>
                              </>
                            ) : (
                              <>
                                <ChevronDown className="w-3.5 h-3.5" />
                                <span>展开全文（共 {entry.content.length} 字）</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  {entry.images && entry.images.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {entry.images.map((imgSrc, imgIdx) => (
                        <button
                          key={imgIdx}
                          type="button"
                          onClick={() => setLightboxImage(imgSrc)}
                          className="group relative w-20 h-20 rounded-xl overflow-hidden border border-stone-200 bg-stone-50 hover:border-[#27563c] transition-colors"
                          title="点击查看大图"
                        >
                          <img
                            src={imgSrc}
                            alt={`${entry.title} 配图 ${imgIdx + 1}`}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 3: 历史生成档案 ==================== */}
      {mainTab === 'history' && (
        <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-stone-100 flex items-center justify-between text-xs font-bold text-stone-700">
            <span>AI 生成研学方案档案（{historyPlans.length}）</span>
            <button
              type="button"
              onClick={() => void loadPlannerHistory()}
              className="inline-flex items-center gap-1 text-stone-500 hover:text-stone-900"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
              刷新
            </button>
          </div>
          {historyPlans.length === 0 ? (
            <div className="py-14 text-center text-xs text-stone-400">
              暂无已保存的方案档案（管理员登录后生成的方案会自动归档至此）。
            </div>
          ) : (
            <div className="divide-y divide-stone-100">
              {historyPlans.map((rec) => (
                <div
                  key={rec.id}
                  className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-stone-50/70 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="font-bold text-sm text-stone-900 truncate">{rec.title}</div>
                    <div className="text-[11px] text-stone-400 flex flex-wrap items-center gap-3">
                      <span>{(rec.updatedAt || rec.createdAt).slice(0, 16).replace('T', ' ')}</span>
                      {rec.demand && (
                        <span>
                          {rec.demand.audience} · {rec.demand.peopleCount}人 · {rec.demand.durationHours}小时
                        </span>
                      )}
                      {rec.plan?.mapRouteMarkers && rec.plan.mapRouteMarkers.length > 0 && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                          🗺️ {rec.plan.mapRouteMarkers.length} 点位
                          {(() => {
                            const wps = rec.plan.mapRouteMarkers.reduce(
                              (s, m) => s + (m.waypointsToNext?.length ?? 0),
                              0
                            );
                            return wps > 0 ? ` · ${wps} 折点` : '';
                          })()}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-shrink-0">
                    {rec.plan && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const nextPlan = { ...rec.plan!, id: rec.plan!.id || rec.id };
                            setCurrentPlan(nextPlan);
                            setEditingSchedule(false);
                            setRouteDirty(false);
                            savePlanToLocalDraft(nextPlan, ownerKey);
                            setPreviewMode('structured');
                            setMainTab('planner');
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#183325] text-white font-bold hover:bg-[#234935]"
                        >
                          查看 / 排版
                        </button>
                        <button
                          type="button"
                          disabled={exportingDoc}
                          onClick={() => rec.plan && void handleExportWord(rec.plan, 'client')}
                          className="px-3 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 font-semibold text-stone-700 disabled:opacity-50"
                        >
                          导出 Word
                        </button>
                      </>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteHistoryPlan(rec.id, rec.title)}
                        className="p-1.5 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50"
                        title="删除"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== 社媒链接一键导入弹窗（小红书 / 抖音 -> 外部学习库） ==================== */}
      {showSocialModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs">
          <div
            onPaste={handleXhsModalPaste}
            className="w-full max-w-xl bg-white rounded-2xl border border-stone-200 shadow-2xl overflow-hidden"
          >
            <div
              className={`px-5 py-4 border-b border-stone-100 flex items-center justify-between ${
                socialPlatform === 'douyin' ? 'bg-stone-900 text-white' : 'bg-[#fff5f6]'
              }`}
            >
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg bg-black/10 p-0.5 border border-black/10">
                  <button
                    type="button"
                    onClick={() => {
                      setSocialPlatform('xiaohongshu');
                      setSocialNotice(null);
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                      socialPlatform === 'xiaohongshu'
                        ? 'bg-[#ff2442] text-white'
                        : socialPlatform === 'douyin'
                        ? 'text-stone-300 hover:text-white'
                        : 'text-stone-600'
                    }`}
                  >
                    📕 小红书
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSocialPlatform('douyin');
                      setSocialNotice(null);
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                      socialPlatform === 'douyin'
                        ? 'bg-stone-700 text-white'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    🎵 抖音
                  </button>
                </div>
                <h3
                  className={`text-sm font-extrabold ${
                    socialPlatform === 'douyin' ? 'text-white' : 'text-stone-900'
                  }`}
                >
                  链接学习 · 外部灵感库
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSocialModal(false)}
                className={`p-1 rounded-lg ${
                  socialPlatform === 'douyin'
                    ? 'text-stone-300 hover:text-white'
                    : 'text-stone-400 hover:text-stone-700'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs max-h-[80vh] overflow-y-auto">
              {/* 步骤 1：粘贴链接、口令或直接附带笔记正文 */}
              <form onSubmit={handleParseSocial} className="space-y-2.5">
                <label className="block font-bold text-stone-700">
                  第 1 步：粘贴{socialPlatform === 'douyin' ? '抖音' : '小红书'}链接、分享口令（可连同正文一起粘贴）
                </label>
                <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-start">
                  <textarea
                    rows={3}
                    required
                    value={socialInput}
                    onChange={(e) => handleSocialInputChange(e.target.value)}
                    placeholder={
                      socialPlatform === 'douyin'
                        ? '粘贴 https://v.douyin.com/... 或整段抖音分享口令'
                        : '粘贴小红书链接 / 分享口令；若小红书网页已打开，也可直接把正文一起粘贴到这里'
                    }
                    className="flex-1 px-3 py-2 rounded-xl border border-stone-200 focus:outline-none focus:border-[#183325]"
                  />
                  <button
                    type="submit"
                    disabled={socialParsing || socialScreenshotParsing}
                    className={`px-4 py-2.5 rounded-xl text-white font-bold whitespace-nowrap disabled:opacity-50 ${
                      socialPlatform === 'douyin'
                        ? 'bg-stone-900 hover:bg-black'
                        : 'bg-[#ff2442] hover:bg-[#e01e3a]'
                    }`}
                  >
                    {socialParsing ? '解析中…' : '一键解析'}
                  </button>
                </div>
              </form>

              {socialPlatform === 'xiaohongshu' && (
                <div className="p-2.5 rounded-xl bg-rose-50/70 border border-rose-200/80 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-rose-950 font-medium leading-relaxed">
                    纯线上学习：直接在此 <strong>Ctrl+V 粘贴</strong>或多选上传笔记截图 / 活动配图（最多 6 张），结合正文由 AI 在线提炼课程流程与物料细节
                  </span>
                  <label
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-rose-100/60 border border-rose-300 text-[#ff2442] text-[11px] font-bold transition-colors ${
                      socialScreenshotParsing ? 'opacity-60 cursor-wait' : 'cursor-pointer'
                    }`}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{socialScreenshotParsing ? '处理图片中…' : '上传配图 / 截图'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={socialScreenshotParsing}
                      onChange={(e) => {
                        const fl = e.target.files;
                        if (fl && fl.length > 0) {
                          if (!socialDraft && fl.length === 1) {
                            void handleXhsScreenshotFile(fl[0]);
                          } else {
                            void handleAddSocialImages(fl);
                          }
                        }
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
              )}

              {socialNotice && (
                <div
                  className={`p-3 rounded-xl border text-xs font-medium ${
                    socialNotice.type === 'error'
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : socialNotice.type === 'warn'
                      ? 'bg-amber-50 text-amber-900 border-amber-200'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  }`}
                >
                  {socialNotice.text}
                </div>
              )}

              {/* 步骤 2：确认并存入外部学习库 */}
              {socialDraft && (
                <form onSubmit={handleSaveSocialDraft} className="space-y-3 pt-2 border-t border-stone-100">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-stone-700">第 2 步：核对内容并存入外部学习库</span>
                    <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-bold">
                      🌐 外部隔离区
                    </span>
                  </div>

                  <div>
                    <label className="block font-bold text-stone-600 mb-1">灵感标题 *</label>
                    <input
                      type="text"
                      required
                      value={socialDraft.title}
                      onChange={(e) => setSocialDraft({ ...socialDraft, title: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-stone-600 mb-1">标签</label>
                    <input
                      type="text"
                      value={socialDraft.tags}
                      onChange={(e) => setSocialDraft({ ...socialDraft, tags: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="font-bold text-stone-600">活动流程与灵感正文 *</label>
                      {socialPlatform === 'xiaohongshu' && (
                        <button
                          type="button"
                          disabled={socialRefining || !socialDraft.content.trim()}
                          onClick={() => void handleRefineSocialDraft()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-[11px] font-bold disabled:opacity-50 transition-colors"
                        >
                          <Sparkles className={`w-3 h-3 ${socialRefining ? 'animate-spin' : ''}`} />
                          <span>{socialRefining ? '正在提炼…' : 'AI 提炼课程结构'}</span>
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={7}
                      required
                      value={socialDraft.content}
                      onChange={(e) => setSocialDraft({ ...socialDraft, content: e.target.value })}
                      placeholder="若链接被小红书限制访问，可直接全选复制笔记正文粘贴到这里，再点击右上角「AI 提炼课程结构」…"
                      className="w-full px-3 py-2 rounded-xl border border-stone-200"
                    />
                  </div>

                  {/* 配图画廊预览 */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-stone-600">
                        活动配图与物料图（{socialDraft.images?.length || 0} / 6 张）
                      </span>
                      <label className="text-[11px] font-bold text-[#27563c] hover:underline cursor-pointer">
                        + 添加图片
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          onChange={(e) => {
                            if (e.target.files && e.target.files.length > 0) {
                              void handleAddSocialImages(e.target.files);
                            }
                            e.target.value = '';
                          }}
                          className="hidden"
                        />
                      </label>
                    </div>
                    {socialDraft.images && socialDraft.images.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {socialDraft.images.map((src, idx) => (
                          <div
                            key={idx}
                            className="relative w-16 h-16 rounded-xl overflow-hidden border border-stone-200 bg-stone-50"
                          >
                            <img
                              src={src}
                              alt={`配图 ${idx + 1}`}
                              onClick={() => setLightboxImage(src)}
                              className="w-full h-full object-cover cursor-pointer"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setSocialDraft({
                                  ...socialDraft,
                                  images: (socialDraft.images || []).filter((_, i) => i !== idx),
                                })
                              }
                              className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/65 text-white flex items-center justify-center text-[10px]"
                              title="移除图片"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowSocialModal(false)}
                      className="px-4 py-2 rounded-xl border border-stone-200 text-stone-600 font-semibold"
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      disabled={savingEntry}
                      className="px-4 py-2 rounded-xl bg-[#183325] hover:bg-[#234935] text-white font-bold disabled:opacity-50"
                    >
                      {savingEntry ? '正在保存…' : '存入外部学习库'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== 园区地图导入与 AI 分区识别弹窗 ==================== */}
      {showParkMapModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-6xl bg-white rounded-2xl border border-stone-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-5 py-3.5 border-b border-stone-100 flex items-center justify-between bg-emerald-50/60">
              <div className="flex items-center gap-2">
                <MapIcon className="w-5 h-5 text-emerald-700" />
                <div>
                  <h3 className="text-sm font-extrabold text-stone-900">
                    园区地图打点、道路标定与 AI 功能分区识别
                  </h3>
                  <p className="text-[11px] text-stone-500">
                    支持在地图上直接打点、填写各点位实况描述、连接真实步行道路与过桥耗时，让 AI 生成的路线沿道路走、时间准、不重复
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowParkMapModal(false)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveParkMapAndSync}
              className="p-5 space-y-4 overflow-y-auto text-xs flex-1"
            >
              {/* 上传与识别操作条 */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                <div className="md:col-span-5 space-y-2.5">
                  <div className="border-2 border-dashed border-emerald-200 rounded-xl bg-stone-50 p-3 text-center space-y-2">
                    {mapDraft.imageDataUrl ? (
                      <img
                        src={mapDraft.imageDataUrl}
                        alt={mapDraft.mapName}
                        onClick={() => setLightboxImage(mapDraft.imageDataUrl)}
                        title="点击放大查看地图细节"
                        className="w-full max-h-52 object-contain rounded-lg bg-white border border-stone-200 cursor-zoom-in"
                      />
                    ) : (
                      <div className="py-10 text-stone-400">
                        <MapIcon className="w-8 h-8 mx-auto mb-1.5 text-emerald-600/60" />
                        <p className="font-semibold">尚未上传园区平面图</p>
                        <p className="text-[10px] mt-1">支持 JPG / PNG / WebP 图片及 PDF 导览图</p>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <label className="px-3 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-100 font-bold text-stone-700 cursor-pointer">
                        {mapLoadingFile
                          ? '正在解析地图…'
                          : mapDraft.imageDataUrl
                          ? '更换地图 (图/PDF)'
                          : '选择地图图片 / PDF'}
                        <input
                          type="file"
                          accept="image/*,.pdf,application/pdf"
                          disabled={mapLoadingFile}
                          onChange={(e) => void handleSelectParkMapFile(e)}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={mapRecognizing || mapLoadingFile || !mapDraft.imageDataUrl}
                        onClick={() => void handleRecognizeParkMap()}
                        className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold disabled:opacity-50 inline-flex items-center gap-1"
                      >
                        <Sparkles className={`w-3.5 h-3.5 ${mapRecognizing ? 'animate-spin' : ''}`} />
                        <span>{mapRecognizing ? 'AI 正在识图分区…' : 'AI 识别功能分区'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div className="md:col-span-7 space-y-3">
                  <div>
                    <label className="block font-bold text-stone-700 mb-1">地图名称</label>
                    <input
                      type="text"
                      value={mapDraft.mapName}
                      onChange={(e) => setMapDraft({ ...mapDraft, mapName: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-stone-700 mb-1">
                      园区整体空间格局说明（供 AI 把控方位与主出入口）
                    </label>
                    <textarea
                      rows={3}
                      value={mapDraft.overallLayoutSummary}
                      onChange={(e) =>
                        setMapDraft({ ...mapDraft, overallLayoutSummary: e.target.value })
                      }
                      placeholder="例如：西门为主入口，进门北侧是开营大草坪，中轴为水稻体验田与稻田餐厅，东侧依次连接农具工坊与小森林营地…"
                      className="w-full px-3 py-2 rounded-xl border border-stone-200"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-stone-700 mb-1">
                      推荐串联步行路线（每行一条，AI 策划优先按此路线顺路排期）
                    </label>
                    <textarea
                      rows={2}
                      value={mapDraft.walkingRoutes.join('\n')}
                      onChange={(e) =>
                        setMapDraft({
                          ...mapDraft,
                          walkingRoutes: e.target.value
                            .split('\n')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder="西门入口 -> 开营草坪 -> 核心水稻田 -> 农具工坊 -> 稻田餐厅"
                      className="w-full px-3 py-2 rounded-xl border border-stone-200"
                    />
                  </div>
                </div>
              </div>

              {mapNotice && (
                <div
                  className={`p-3 rounded-xl border font-medium ${
                    mapNotice.type === 'error'
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : mapNotice.type === 'warn'
                      ? 'bg-amber-50 text-amber-900 border-amber-200'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  }`}
                >
                  {mapNotice.text}
                </div>
              )}

              {/* 可视化地图打点、实况描述与真实道路连线工作台 */}
              {mapDraft.imageDataUrl && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-extrabold text-stone-900">
                      景区点位可视化打点、实况标注与真实道路连线
                    </h4>
                    <span className="text-[11px] text-stone-500">
                      所有修改将在点击底部「保存地图并同步至园区设施库」后生效
                    </span>
                  </div>
                  <ParkMapZoneAnnotator
                    imageDataUrl={mapDraft.imageDataUrl}
                    mapName={mapDraft.mapName}
                    zones={mapDraft.zones}
                    roadEdges={mapDraft.roadEdges || []}
                    initialTab={parkMapInitialTab}
                    onZonesChange={(nextZones) =>
                      setMapDraft((prev) => ({ ...prev, zones: nextZones }))
                    }
                    onRoadEdgesChange={(nextEdges) =>
                      setMapDraft((prev) => ({ ...prev, roadEdges: nextEdges }))
                    }
                  />
                </div>
              )}

              {/* 已识别的功能分区清单 */}
              <div className="space-y-2.5 pt-2 border-t border-stone-100">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-extrabold text-stone-900">
                    识别出的功能分区 ({mapDraft.zones.length})
                    <span className="font-normal text-stone-400 ml-2">
                      可直接修改名称、属性、相邻关系与说明，勾选后保存同步至「园区实景与设施库」
                    </span>
                  </h4>
                  <div className="flex items-center gap-2">
                    {mapDraft.zones.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const allSelected = mapDraft.zones.every((z) => z.selected !== false);
                          setMapDraft((prev) => ({
                            ...prev,
                            zones: prev.zones.map((z) => ({ ...z, selected: !allSelected })),
                          }));
                        }}
                        className="px-2.5 py-1 rounded-lg border border-stone-200 hover:bg-stone-50 font-semibold text-stone-600"
                      >
                        {mapDraft.zones.every((z) => z.selected !== false) ? '取消全选' : '全部勾选'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setMapDraft((prev) => ({
                          ...prev,
                          zones: [
                            ...prev.zones,
                            {
                              title: `新功能分区 ${prev.zones.length + 1}`,
                              category: '园区功能分区',
                              indoorOutdoor: '户外',
                              capacity: '60 人',
                              durationHint: '45-60 分钟',
                              seasonHint: '全年可用',
                              adjacentZones: '',
                              tags: '研学点位',
                              content: '',
                              selected: true,
                            },
                          ],
                        }))
                      }
                      className="px-2.5 py-1 rounded-lg border border-stone-200 hover:bg-stone-50 font-bold text-stone-700 inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>手动添加分区</span>
                    </button>
                  </div>
                </div>

                {mapDraft.zones.length === 0 ? (
                  <div className="p-6 rounded-xl border border-dashed border-stone-300 text-center text-stone-400">
                    上传图片或 PDF 地图后点击「AI 识别功能分区」，或点击右上角「手动添加分区」。
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {mapDraft.zones.map((z, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-xl border border-stone-200 bg-stone-50/50 space-y-2"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setMapDraft((prev) => ({
                                ...prev,
                                zones: prev.zones.map((item, i) =>
                                  i === idx ? { ...item, selected: item.selected === false } : item
                                ),
                              }))
                            }
                            className={`w-5 h-5 rounded flex items-center justify-center border shrink-0 ${
                              z.selected !== false
                                ? 'bg-emerald-700 border-emerald-700 text-white'
                                : 'bg-white border-stone-300 text-transparent'
                            }`}
                            title="是否同步入库"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-[10px] font-mono font-bold text-stone-400">
                            #{idx + 1}
                          </span>
                          <input
                            type="text"
                            value={z.title}
                            onChange={(e) =>
                              setMapDraft((prev) => ({
                                ...prev,
                                zones: prev.zones.map((item, i) =>
                                  i === idx ? { ...item, title: e.target.value } : item
                                ),
                              }))
                            }
                            placeholder="分区名称"
                            className="flex-1 min-w-[140px] px-2.5 py-1 rounded-lg border border-stone-200 bg-white font-bold"
                          />
                          <select
                            value={z.indoorOutdoor}
                            onChange={(e) =>
                              setMapDraft((prev) => ({
                                ...prev,
                                zones: prev.zones.map((item, i) =>
                                  i === idx
                                    ? {
                                        ...item,
                                        indoorOutdoor: e.target.value as ParkMapZoneItem['indoorOutdoor'],
                                      }
                                    : item
                                ),
                              }))
                            }
                            className="px-2 py-1 rounded-lg border border-stone-200 bg-white font-semibold"
                          >
                            <option value="户外">户外</option>
                            <option value="室内">室内</option>
                            <option value="半室内">半室内</option>
                          </select>
                          <input
                            type="text"
                            value={z.capacity}
                            onChange={(e) =>
                              setMapDraft((prev) => ({
                                ...prev,
                                zones: prev.zones.map((item, i) =>
                                  i === idx ? { ...item, capacity: e.target.value } : item
                                ),
                              }))
                            }
                            placeholder="承载人数"
                            className="w-28 px-2.5 py-1 rounded-lg border border-stone-200 bg-white"
                          />
                          <input
                            type="text"
                            value={z.category}
                            onChange={(e) =>
                              setMapDraft((prev) => ({
                                ...prev,
                                zones: prev.zones.map((item, i) =>
                                  i === idx ? { ...item, category: e.target.value } : item
                                ),
                              }))
                            }
                            placeholder="分区分类"
                            className="w-28 px-2.5 py-1 rounded-lg border border-stone-200 bg-white"
                          />
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() =>
                                setMapDraft((prev) => {
                                  if (idx === 0) return prev;
                                  const next = [...prev.zones];
                                  [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                                  return { ...prev, zones: next };
                                })
                              }
                              className="p-1 text-stone-400 hover:text-stone-700 disabled:opacity-30"
                              title="上移顺序"
                            >
                              <ChevronUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === mapDraft.zones.length - 1}
                              onClick={() =>
                                setMapDraft((prev) => {
                                  if (idx >= prev.zones.length - 1) return prev;
                                  const next = [...prev.zones];
                                  [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                                  return { ...prev, zones: next };
                                })
                              }
                              className="p-1 text-stone-400 hover:text-stone-700 disabled:opacity-30"
                              title="下移顺序"
                            >
                              <ChevronDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setMapDraft((prev) => ({
                                  ...prev,
                                  zones: prev.zones.filter((_, i) => i !== idx),
                                }))
                              }
                              className="p-1 text-stone-400 hover:text-red-600"
                              title="移除该分区"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={z.adjacentZones}
                            onChange={(e) =>
                              setMapDraft((prev) => ({
                                ...prev,
                                zones: prev.zones.map((item, i) =>
                                  i === idx ? { ...item, adjacentZones: e.target.value } : item
                                ),
                              }))
                            }
                            placeholder="相邻分区（如：紧邻稻田餐厅）"
                            className="px-2.5 py-1 rounded-lg border border-stone-200 bg-white"
                          />
                          <input
                            type="text"
                            value={z.durationHint}
                            onChange={(e) =>
                              setMapDraft((prev) => ({
                                ...prev,
                                zones: prev.zones.map((item, i) =>
                                  i === idx ? { ...item, durationHint: e.target.value } : item
                                ),
                              }))
                            }
                            placeholder="建议停留时长（如：45-60 分钟）"
                            className="px-2.5 py-1 rounded-lg border border-stone-200 bg-white"
                          />
                          <input
                            type="text"
                            value={z.tags}
                            onChange={(e) =>
                              setMapDraft((prev) => ({
                                ...prev,
                                zones: prev.zones.map((item, i) =>
                                  i === idx ? { ...item, tags: e.target.value } : item
                                ),
                              }))
                            }
                            placeholder="关键词标签（逗号分隔）"
                            className="px-2.5 py-1 rounded-lg border border-stone-200 bg-white"
                          />
                        </div>

                        <textarea
                          rows={2}
                          value={z.content}
                          onChange={(e) =>
                            setMapDraft((prev) => ({
                              ...prev,
                              zones: prev.zones.map((item, i) =>
                                i === idx ? { ...item, content: e.target.value } : item
                              ),
                            }))
                          }
                          placeholder="空间特征与适合开展的研学活动描述"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="sticky bottom-0 -mx-5 -mb-5 px-5 py-3 border-t border-stone-200 bg-white/95 backdrop-blur-xs z-30 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-stone-500">
                  提示：打点定位或连接真实道路后，点击右侧保存按钮即可生效并同步设施库
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowParkMapModal(false)}
                    className="px-4 py-2 rounded-xl border border-stone-200 text-stone-600 font-semibold hover:bg-stone-50"
                  >
                    关闭
                  </button>
                  <button
                    type="submit"
                    disabled={mapSaving}
                    className="px-4 py-2 rounded-xl bg-[#183325] hover:bg-[#234935] text-white font-bold disabled:opacity-50"
                  >
                    {mapSaving ? '保存同步中…' : '保存地图并同步至园区设施库'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== 知识库条目新增/编辑弹窗 ==================== */}
      {editingEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs">
          <div className="w-full max-w-xl bg-white rounded-2xl border border-stone-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-stone-900">
                {isNewEntry ? '新增知识库条目' : '编辑知识库条目'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEntry} className="p-5 space-y-3.5 max-h-[78vh] overflow-y-auto text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-stone-700 mb-1">所属知识分区 *</label>
                  <select
                    value={editingEntry.scope || 'park_resource'}
                    onChange={(e) =>
                      setEditingEntry({
                        ...editingEntry,
                        scope: e.target.value as KnowledgeScope,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white font-semibold"
                  >
                    <option value="park_resource">🌿 园区实景与设施（内部落地约束）</option>
                    <option value="internal_case">📚 内部案例与经验（内部学习库）</option>
                    <option value="external_reference">🌐 外部借鉴知识库（隔离参考区）</option>
                    <option value="cost_pricing">💰 成本与报价知识库（定价参考）</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">分类标签</label>
                  <input
                    type="text"
                    value={editingEntry.category || ''}
                    onChange={(e) => setEditingEntry({ ...editingEntry, category: e.target.value })}
                    placeholder="如：园区场地 / 农耕案例 / 外部灵感"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-stone-700 mb-1">条目名称 / 标题 *</label>
                <input
                  type="text"
                  required
                  value={editingEntry.title || ''}
                  onChange={(e) => setEditingEntry({ ...editingEntry, title: e.target.value })}
                  placeholder="例如：西门草木染工坊 / 春季插秧半日线路复盘"
                  className="w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-stone-700 mb-1">承载能力 / 人数</label>
                  <input
                    type="text"
                    value={editingEntry.capacity || ''}
                    onChange={(e) => setEditingEntry({ ...editingEntry, capacity: e.target.value })}
                    placeholder="如：最多80人"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">参考时长</label>
                  <input
                    type="text"
                    value={editingEntry.durationHint || ''}
                    onChange={(e) =>
                      setEditingEntry({ ...editingEntry, durationHint: e.target.value })
                    }
                    placeholder="如：60-90分钟"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">适用季节</label>
                  <input
                    type="text"
                    value={editingEntry.seasonHint || ''}
                    onChange={(e) =>
                      setEditingEntry({ ...editingEntry, seasonHint: e.target.value })
                    }
                    placeholder="如：春秋两季 / 全年"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-stone-700 mb-1">关键词（逗号分隔）</label>
                  <input
                    type="text"
                    value={editingEntry.tags || ''}
                    onChange={(e) => setEditingEntry({ ...editingEntry, tags: e.target.value })}
                    placeholder="如：水稻,非遗,雨天备选"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">来源说明</label>
                  <input
                    type="text"
                    value={editingEntry.sourceName || ''}
                    onChange={(e) =>
                      setEditingEntry({ ...editingEntry, sourceName: e.target.value })
                    }
                    placeholder="如：园区盘点 / 外部公众号案例"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-stone-700 mb-1">详细内容 / 设施参数 / 经验要点 *</label>
                <textarea
                  rows={6}
                  required
                  value={editingEntry.content || ''}
                  onChange={(e) => setEditingEntry({ ...editingEntry, content: e.target.value })}
                  placeholder="详细描述场地可用设备、历史执行注意事项、或可借鉴的活动步骤..."
                  className="w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-stone-700">
                    参考配图（{editingEntry.images?.length || 0} / 6 张）
                  </span>
                  <label className="text-[11px] font-bold text-[#27563c] hover:underline cursor-pointer">
                    + 上传图片
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={async (e) => {
                        const fl = e.target.files;
                        if (!fl || fl.length === 0) return;
                        const added: string[] = [];
                        for (const f of Array.from(fl).slice(0, 6)) {
                          if (!f.type.startsWith('image/')) continue;
                          const url = await compressImageToWebpDataUrl(f, 960, 0.78);
                          if (url.length <= 380_000) added.push(url);
                        }
                        e.target.value = '';
                        setEditingEntry((prev) =>
                          prev
                            ? {
                                ...prev,
                                images: [...(prev.images || []), ...added].slice(0, 6),
                              }
                            : prev
                        );
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
                {editingEntry.images && editingEntry.images.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {editingEntry.images.map((src, idx) => (
                      <div
                        key={idx}
                        className="relative w-16 h-16 rounded-xl overflow-hidden border border-stone-200 bg-stone-50"
                      >
                        <img
                          src={src}
                          alt={`条目配图 ${idx + 1}`}
                          onClick={() => setLightboxImage(src)}
                          className="w-full h-full object-cover cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setEditingEntry({
                              ...editingEntry,
                              images: (editingEntry.images || []).filter((_, i) => i !== idx),
                            })
                          }
                          className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/65 text-white flex items-center justify-center text-[10px]"
                          title="移除图片"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-stone-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingEntry(null)}
                  className="px-4 py-2 rounded-xl border border-stone-200 text-stone-600 font-semibold"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={savingEntry}
                  className="px-4 py-2 rounded-xl bg-[#183325] hover:bg-[#234935] text-white font-bold disabled:opacity-50"
                >
                  {savingEntry ? '保存中…' : '保存条目'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== 微信长图海报预览弹窗 ==================== */}
      {posterPreviewUrl && (
        <div
          onClick={() => setPosterPreviewUrl('')}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-white rounded-2xl border border-stone-200 shadow-2xl p-4 sm:p-5 space-y-3 max-h-[92vh] flex flex-col"
          >
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-extrabold text-stone-900">
                  微信高清行程长图预览（可直接发客户群）
                </h4>
                <p className="text-[11px] text-stone-500">
                  已嵌入当前园区折线路线图、分段行程与对外报价亮点
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPosterPreviewUrl('')}
                className="p-1 text-stone-400 hover:text-stone-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-auto rounded-xl border border-stone-200 bg-stone-100 p-2">
              <img
                src={posterPreviewUrl}
                alt="微信行程长图预览"
                className="w-full h-auto rounded-lg shadow-sm"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPosterPreviewUrl('')}
                className="px-3 py-1.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-600"
              >
                关闭
              </button>
              <a
                href={posterPreviewUrl}
                download={`${(currentPlan?.docTitle || '研学方案').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)}-微信长图.png`}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#183325] hover:bg-[#234935] text-white text-xs font-bold"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>下载高清长图 PNG</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 一键转入排期执行日历弹窗 ==================== */}
      {showScheduleModal && currentPlan && (
        <div
          onClick={() => setShowScheduleModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleConfirmPushSchedule}
            className="w-full max-w-lg bg-white rounded-2xl border border-stone-200 shadow-2xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-extrabold text-stone-900">
                  一键转入「排期执行日历」
                </h4>
                <p className="text-[11px] text-stone-500">
                  自动带入活动时间轴、人数、地点与物资清点清单，并检测同日撞团冲突
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowScheduleModal(false)}
                className="p-1 text-stone-400 hover:text-stone-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-stone-700 mb-1">排期日期 *</label>
                <input
                  type="date"
                  required
                  value={scheduleDate}
                  onChange={(e) => {
                    const nextDate = e.target.value;
                    setScheduleDate(nextDate);
                    if (nextDate) void checkConflictsForDate(nextDate, currentPlan);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">集合开始时间 *</label>
                <input
                  type="time"
                  required
                  value={scheduleStartTime}
                  onChange={(e) => setScheduleStartTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-stone-700 mb-1">涉及园区点位 / 路线</label>
              <input
                type="text"
                value={schedulePlace}
                onChange={(e) => setSchedulePlace(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-stone-200"
              />
            </div>

            <div>
              <label className="block font-bold text-stone-700 mb-1">排期备注</label>
              <input
                type="text"
                value={scheduleNote}
                onChange={(e) => setScheduleNote(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-stone-200"
              />
            </div>

            {checkingScheduleConflicts ? (
              <div className="p-2.5 rounded-xl bg-stone-50 text-stone-500 text-[11px]">
                正在检测 {scheduleDate} 排期日历同日团队情况…
              </div>
            ) : scheduleConflicts.length > 0 ? (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-1 text-[11px] text-amber-900">
                <div className="font-bold">⚠️ 同日多团 / 点位错峰提醒：</div>
                {scheduleConflicts.map((msg, i) => (
                  <div key={i}>• {msg}</div>
                ))}
              </div>
            ) : (
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-800">
                ✓ {scheduleDate} 当天暂无其他冲突团期，可直接安排转入。
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100">
              <button
                type="button"
                onClick={() => setShowScheduleModal(false)}
                className="px-4 py-2 rounded-xl border border-stone-200 text-stone-600 font-semibold"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={pushingSchedule}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#183325] hover:bg-[#234935] text-white font-bold disabled:opacity-50"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                <span>{pushingSchedule ? '写入排期中…' : '确认转入排期日历'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== 图片大图预览灯箱 ==================== */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs cursor-zoom-out"
        >
          <div className="relative max-w-4xl max-h-[90vh]">
            <img
              src={lightboxImage}
              alt="知识库配图放大预览"
              className="max-w-full max-h-[85vh] object-contain rounded-xl shadow-2xl bg-white"
            />
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-white text-stone-800 shadow-lg flex items-center justify-center font-bold"
              title="关闭"
            >
              ×
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
