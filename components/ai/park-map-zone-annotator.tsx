'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MapPin,
  Plus,
  Route as RouteIcon,
  MousePointerClick,
  Trash2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  CornerDownRight,
  Clock,
  Footprints,
  X,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Minus,
  Crosshair,
  Move,
  Sparkles,
} from 'lucide-react';
import {
  buildSvgPathD,
  inferZoneCoordinates,
  samplePolylineAtFraction,
  type ParkMapRoadEdge,
  type ParkMapRoadPathType,
  type Point2D,
} from '@/lib/park-map-route';
import {
  JIANGNAN_FARM_PARK_BACKBONE,
  calibrateMinutesPerUnit,
  generateParkRoadNetworkEdges,
  routeAlongBackbone,
} from '@/lib/park-road-backbone';

export type ParkMapZoneEditable = {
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

type ParkMapZoneAnnotatorProps = {
  imageDataUrl: string;
  mapName: string;
  zones: ParkMapZoneEditable[];
  roadEdges: ParkMapRoadEdge[];
  initialTab?: 'pins' | 'roads';
  onZonesChange: (nextZones: ParkMapZoneEditable[]) => void;
  onRoadEdgesChange: (nextEdges: ParkMapRoadEdge[]) => void;
};

type WorkspaceTab = 'pins' | 'roads';
type PinMode = 'move' | 'add_pin';

type DragState =
  | {
      kind: 'zone';
      zoneIndex: number;
      container: HTMLDivElement;
    }
  | {
      kind: 'edge_waypoint';
      edgeId: string;
      waypointIndex: number;
      container: HTMLDivElement;
    };

function clampPct(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val * 10) / 10));
}

function normalizeZoneKey(title: string): string {
  return title.trim().toLowerCase();
}

function computeDistanceMinutes(a: Point2D, b: Point2D, waypoints: Point2D[] = []): number {
  const pts = [a, ...waypoints, b];
  let len = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    len += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
  }
  return Math.max(1, Math.min(30, Math.round(len * 0.14)));
}

function pointToSegmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

const ROAD_STYLE_META: Record<
  ParkMapRoadPathType,
  { label: string; stroke: string; dash?: string; badgeBg: string }
> = {
  road: {
    label: '园路主干道',
    stroke: '#0d9488',
    badgeBg: 'bg-teal-600 text-white',
  },
  bridge: {
    label: '过桥通道',
    stroke: '#d97706',
    dash: '4.5 2.5',
    badgeBg: 'bg-amber-600 text-white',
  },
  indoor: {
    label: '室内连廊',
    stroke: '#2563eb',
    dash: '2.5 2',
    badgeBg: 'bg-blue-600 text-white',
  },
};

export function ParkMapZoneAnnotator({
  imageDataUrl,
  mapName,
  zones,
  roadEdges,
  initialTab = 'pins',
  onZonesChange,
  onRoadEdgesChange,
}: ParkMapZoneAnnotatorProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialTab);
  const [pinMode, setPinMode] = useState<PinMode>('move');
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);

  const [selectedZoneIdx, setSelectedZoneIdx] = useState<number | null>(
    zones.length > 0 ? 0 : null
  );
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(
    roadEdges[0]?.id ?? null
  );
  const [roadFromZoneIdx, setRoadFromZoneIdx] = useState<number | null>(null);
  const [hoveredZoneIdx, setHoveredZoneIdx] = useState<number | null>(null);

  // 专属「真实道路连接」区块显隐与聚焦控制
  const [showAllLabelsInRoadTab, setShowAllLabelsInRoadTab] = useState<boolean>(false);
  const [focusActiveRoad, setFocusActiveRoad] = useState<boolean>(true);
  const [showRoadDurationBadges, setShowRoadDurationBadges] = useState<boolean>(true);
  const [allowDragPinsInRoadTab, setAllowDragPinsInRoadTab] = useState<boolean>(false);
  const [showLabelsInPinTab, setShowLabelsInPinTab] = useState<boolean>(true);
  const [showBackboneSkeleton, setShowBackboneSkeleton] = useState<boolean>(true);
  const [backboneSyncTip, setBackboneSyncTip] = useState<string>('');

  // 下拉快速新建道路表单状态
  const [newRoadFromIdx, setNewRoadFromIdx] = useState<number>(0);
  const [newRoadToIdx, setNewRoadToIdx] = useState<number>(zones.length > 1 ? 1 : 0);
  const [newRoadMinutes, setNewRoadMinutes] = useState<number>(4);
  const [newRoadType, setNewRoadType] = useState<ParkMapRoadPathType>('road');

  const [aspectRatio, setAspectRatio] = useState<number>(1.35);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const zonesRef = useRef(zones);
  zonesRef.current = zones;
  const roadEdgesRef = useRef(roadEdges);
  roadEdgesRef.current = roadEdges;

  useEffect(() => {
    setActiveTab(initialTab);
    setRoadFromZoneIdx(null);
    setAllowDragPinsInRoadTab(false);
  }, [initialTab]);

  useEffect(() => {
    if (zones.length > 0) {
      if (newRoadFromIdx >= zones.length) setNewRoadFromIdx(0);
      if (newRoadToIdx >= zones.length) setNewRoadToIdx(zones.length > 1 ? 1 : 0);
    }
  }, [zones.length, newRoadFromIdx, newRoadToIdx]);

  const zoneCoords = useMemo(() => {
    return zones.map((z, idx) => {
      if (
        typeof z.x === 'number' &&
        typeof z.y === 'number' &&
        Number.isFinite(z.x) &&
        Number.isFinite(z.y)
      ) {
        return {
          x: clampPct(z.x, 1, 99),
          y: clampPct(z.y, 1, 99),
        };
      }
      return inferZoneCoordinates(z, idx, zones.length);
    });
  }, [zones]);

  const zoneIndexByTitle = useMemo(() => {
    const map = new Map<string, number>();
    zones.forEach((z, idx) => {
      const k = normalizeZoneKey(z.title);
      if (k) map.set(k, idx);
    });
    return map;
  }, [zones]);

  const calibratedMinutesPerUnit = useMemo(
    () => calibrateMinutesPerUnit(zones, roadEdges),
    [zones, roadEdges]
  );

  const backboneNodeMap = useMemo(
    () => new Map(JIANGNAN_FARM_PARK_BACKBONE.nodes.map((n) => [n.id, n])),
    []
  );

  useEffect(() => {
    if (
      activeTab === 'roads' &&
      newRoadFromIdx !== newRoadToIdx &&
      zoneCoords[newRoadFromIdx] &&
      zoneCoords[newRoadToIdx]
    ) {
      const routed = routeAlongBackbone(zoneCoords[newRoadFromIdx], zoneCoords[newRoadToIdx], {
        minutesPerUnit: calibratedMinutesPerUnit,
      });
      setNewRoadMinutes(routed.walkingMinutes);
      setNewRoadType(routed.pathType);
    }
  }, [activeTab, newRoadFromIdx, newRoadToIdx, zoneCoords, calibratedMinutesPerUnit]);

  const getRelativePct = (clientX: number, clientY: number, container: HTMLDivElement): Point2D => {
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: 50, y: 50 };
    return {
      x: clampPct(((clientX - rect.left) / rect.width) * 100, 2, 98),
      y: clampPct(((clientY - rect.top) / rect.height) * 100, 3, 97),
    };
  };

  const updateZoneField = (idx: number, patch: Partial<ParkMapZoneEditable>) => {
    const oldZone = zonesRef.current[idx];
    const next = zonesRef.current.map((z, i) => (i === idx ? { ...z, ...patch } : z));
    onZonesChange(next);

    if (
      patch.title !== undefined &&
      oldZone &&
      patch.title.trim() &&
      patch.title.trim() !== oldZone.title.trim()
    ) {
      const oldKey = normalizeZoneKey(oldZone.title);
      const nextTitle = patch.title.trim();
      const updatedEdges = roadEdgesRef.current.map((e) => {
        const fromHit = normalizeZoneKey(e.fromZone) === oldKey;
        const toHit = normalizeZoneKey(e.toZone) === oldKey;
        if (!fromHit && !toHit) return e;
        return {
          ...e,
          ...(fromHit ? { fromZone: nextTitle } : {}),
          ...(toHit ? { toZone: nextTitle } : {}),
        };
      });
      onRoadEdgesChange(updatedEdges);
    }
  };

  const updateEdgeField = (edgeId: string, patch: Partial<ParkMapRoadEdge>) => {
    onRoadEdgesChange(
      roadEdgesRef.current.map((e) => (e.id === edgeId ? { ...e, ...patch } : e))
    );
  };

  const createOrSelectRoadBetween = (
    idxA: number,
    idxB: number,
    minutes?: number,
    pathType: ParkMapRoadPathType = 'road'
  ) => {
    if (idxA < 0 || idxB < 0 || idxA >= zones.length || idxB >= zones.length || idxA === idxB) {
      return;
    }
    const zA = zones[idxA];
    const zB = zones[idxB];
    const k1 = normalizeZoneKey(zA.title);
    const k2 = normalizeZoneKey(zB.title);
    if (!k1 || !k2 || k1 === k2) return;

    const existing = roadEdges.find((edge) => {
      const ek1 = normalizeZoneKey(edge.fromZone);
      const ek2 = normalizeZoneKey(edge.toZone);
      return (ek1 === k1 && ek2 === k2) || (ek1 === k2 && ek2 === k1);
    });

    if (existing) {
      setSelectedEdgeId(existing.id);
      setSelectedZoneIdx(null);
      return;
    }

    const routed = routeAlongBackbone(zoneCoords[idxA], zoneCoords[idxB], {
      minutesPerUnit: calibratedMinutesPerUnit,
    });
    const estMins =
      minutes && Number.isFinite(minutes)
        ? Math.max(1, Math.min(60, Math.round(minutes)))
        : routed.walkingMinutes || computeDistanceMinutes(zoneCoords[idxA], zoneCoords[idxB], routed.waypoints);
    const resolvedType: ParkMapRoadPathType =
      pathType !== 'road' ? pathType : routed.pathType;
    const autoNote =
      routed.bridgeNotes.length > 0
        ? `沿主干道（${routed.bridgeNotes.slice(0, 2).join('；')}）`
        : '';
    const newEdge: ParkMapRoadEdge = {
      id: `road-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      fromZone: zA.title.trim(),
      toZone: zB.title.trim(),
      walkingMinutes: estMins,
      pathType: resolvedType,
      note: autoNote,
      waypoints: routed.waypoints,
    };
    onRoadEdgesChange([...roadEdges, newEdge]);
    setSelectedEdgeId(newEdge.id);
    setSelectedZoneIdx(null);
  };

  const handleAutoCompleteBackboneRoads = () => {
    const generated = generateParkRoadNetworkEdges(zones, roadEdges);
    onRoadEdgesChange(generated.roadEdges);
    setBackboneSyncTip(
      `已保留 ${generated.preservedCount} 条实测道路，按蓝色主干道与实测步速补全 ${generated.addedCount} 条道路/过桥连接与耗时（需点击底部「保存地图并同步至园区设施库」生效）`
    );
    if (generated.roadEdges.length > 0 && !selectedEdgeId) {
      setSelectedEdgeId(generated.roadEdges[0].id);
    }
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!canvasRef.current) return;
    if ((e.target as HTMLElement).closest('[data-annotator-interactive="true"]')) {
      return;
    }

    if (activeTab === 'pins' && pinMode === 'add_pin') {
      const pt = getRelativePct(e.clientX, e.clientY, canvasRef.current);
      const newIdx = zones.length;
      const newZone: ParkMapZoneEditable = {
        title: `新打点分区 ${newIdx + 1}`,
        category: '园区功能分区',
        indoorOutdoor: '户外',
        capacity: '单批可容纳 60 人',
        durationHint: '45-60 分钟',
        seasonHint: '全年可用',
        adjacentZones: '',
        tags: '实地打点',
        content: '',
        x: pt.x,
        y: pt.y,
        selected: true,
      };
      onZonesChange([...zones, newZone]);
      setSelectedZoneIdx(newIdx);
      setSelectedEdgeId(null);
      return;
    }

    if (activeTab === 'roads' && roadFromZoneIdx !== null) {
      setRoadFromZoneIdx(null);
    }
  };

  const handleClickEdgePath = (e: React.MouseEvent<SVGElement>, edge: ParkMapRoadEdge) => {
    e.stopPropagation();
    if (activeTab !== 'roads') {
      setActiveTab('roads');
      setSelectedEdgeId(edge.id);
      setSelectedZoneIdx(null);
      return;
    }

    if (selectedEdgeId !== edge.id || !canvasRef.current) {
      setSelectedEdgeId(edge.id);
      setSelectedZoneIdx(null);
      return;
    }

    const fromIdx = zoneIndexByTitle.get(normalizeZoneKey(edge.fromZone));
    const toIdx = zoneIndexByTitle.get(normalizeZoneKey(edge.toZone));
    if (fromIdx === undefined || toIdx === undefined) return;
    const pt = getRelativePct(e.clientX, e.clientY, canvasRef.current);
    const pts = [zoneCoords[fromIdx], ...(edge.waypoints || []), zoneCoords[toIdx]];

    let bestSegIdx = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const d = pointToSegmentDistance(pt.x, pt.y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
      if (d < bestDist) {
        bestDist = d;
        bestSegIdx = i;
      }
    }

    const nextWaypoints = [...(edge.waypoints || [])];
    nextWaypoints.splice(bestSegIdx, 0, pt);
    updateEdgeField(edge.id, { waypoints: nextWaypoints });
  };

  const handleZonePinPointerDown = (e: React.PointerEvent<HTMLButtonElement>, idx: number) => {
    e.stopPropagation();
    if (activeTab === 'roads' && !allowDragPinsInRoadTab) {
      if (roadFromZoneIdx === null) {
        setRoadFromZoneIdx(idx);
      } else if (roadFromZoneIdx === idx) {
        setRoadFromZoneIdx(null);
      } else {
        createOrSelectRoadBetween(roadFromZoneIdx, idx);
        setRoadFromZoneIdx(null);
      }
      return;
    }

    if (activeTab === 'roads') {
      setHoveredZoneIdx(idx);
    } else {
      setSelectedZoneIdx(idx);
      setSelectedEdgeId(null);
    }
    if (!canvasRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: 'zone',
      zoneIndex: idx,
      container: canvasRef.current,
    };
  };

  const handleWaypointPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    edgeId: string,
    wpIdx: number
  ) => {
    e.stopPropagation();
    if (!canvasRef.current) return;
    setSelectedEdgeId(edgeId);
    setSelectedZoneIdx(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: 'edge_waypoint',
      edgeId,
      waypointIndex: wpIdx,
      container: canvasRef.current,
    };
  };

  const handleMidpointInsertPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    edge: ParkMapRoadEdge,
    insertIndex: number,
    initialPt: Point2D
  ) => {
    e.stopPropagation();
    if (!canvasRef.current) return;
    const nextWaypoints = [...(edge.waypoints || [])];
    nextWaypoints.splice(insertIndex, 0, initialPt);
    const updatedEdges = roadEdgesRef.current.map((item) =>
      item.id === edge.id ? { ...item, waypoints: nextWaypoints } : item
    );
    roadEdgesRef.current = updatedEdges;
    onRoadEdgesChange(updatedEdges);
    setSelectedEdgeId(edge.id);
    setSelectedZoneIdx(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: 'edge_waypoint',
      edgeId: edge.id,
      waypointIndex: insertIndex,
      container: canvasRef.current,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const pt = getRelativePct(e.clientX, e.clientY, drag.container);
    if (drag.kind === 'zone') {
      const nextZones = zonesRef.current.map((z, i) =>
        i === drag.zoneIndex ? { ...z, x: pt.x, y: pt.y } : z
      );
      zonesRef.current = nextZones;
      onZonesChange(nextZones);
    } else if (drag.kind === 'edge_waypoint') {
      const nextEdges = roadEdgesRef.current.map((edge) => {
        if (edge.id !== drag.edgeId) return edge;
        const wps = [...(edge.waypoints || [])];
        if (drag.waypointIndex >= 0 && drag.waypointIndex < wps.length) {
          wps[drag.waypointIndex] = pt;
        }
        return { ...edge, waypoints: wps };
      });
      roadEdgesRef.current = nextEdges;
      onRoadEdgesChange(nextEdges);
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const activeZone =
    selectedZoneIdx !== null && selectedZoneIdx >= 0 && selectedZoneIdx < zones.length
      ? zones[selectedZoneIdx]
      : null;
  const activeZoneCoord =
    selectedZoneIdx !== null && selectedZoneIdx >= 0 && selectedZoneIdx < zoneCoords.length
      ? zoneCoords[selectedZoneIdx]
      : null;
  const activeEdge = selectedEdgeId
    ? roadEdges.find((e) => e.id === selectedEdgeId) || null
    : null;

  const activeEdgeEndKeys = useMemo(() => {
    if (!activeEdge) return new Set<string>();
    return new Set([
      normalizeZoneKey(activeEdge.fromZone),
      normalizeZoneKey(activeEdge.toZone),
    ]);
  }, [activeEdge]);

  const content = (
    <div
      className={`rounded-2xl border border-emerald-200 bg-emerald-50/30 p-3 space-y-3 ${
        isExpanded ? 'h-full flex flex-col bg-white' : ''
      }`}
    >
      {/* 顶部双区块切换：点位打点与实况 vs 专门真实道路连接区块 */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-emerald-200/70">
        <div className="inline-flex rounded-xl bg-white border border-stone-200 p-1 gap-1 shadow-2xs">
          <button
            type="button"
            onClick={() => {
              setActiveTab('pins');
              setRoadFromZoneIdx(null);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors ${
              activeTab === 'pins'
                ? 'bg-[#183325] text-white shadow-xs'
                : 'text-stone-600 hover:bg-stone-50'
            }`}
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>1. 点位打点与实况</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                activeTab === 'pins'
                  ? 'bg-white/20 text-white'
                  : 'bg-stone-100 text-stone-600'
              }`}
            >
              {zones.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('roads');
              setRoadFromZoneIdx(null);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors ${
              activeTab === 'roads'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-teal-800 hover:bg-teal-50'
            }`}
          >
            <RouteIcon className="w-3.5 h-3.5" />
            <span>2. 真实道路连接（清爽去遮挡）</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                activeTab === 'roads'
                  ? 'bg-white/20 text-white'
                  : 'bg-teal-100 text-teal-800'
              }`}
            >
              {roadEdges.length}
            </span>
          </button>
        </div>

        {/* 右侧工具条（按当前区块动态显示） */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {activeTab === 'pins' ? (
            <>
              <button
                type="button"
                onClick={() => setPinMode('move')}
                className={`px-2.5 py-1.5 rounded-lg font-bold inline-flex items-center gap-1 border ${
                  pinMode === 'move'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                }`}
              >
                <MousePointerClick className="w-3.5 h-3.5" />
                <span>拖拽点位</span>
              </button>
              <button
                type="button"
                onClick={() => setPinMode('add_pin')}
                className={`px-2.5 py-1.5 rounded-lg font-bold inline-flex items-center gap-1 border ${
                  pinMode === 'add_pin'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-emerald-800 border-emerald-200 hover:bg-emerald-50'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>点击地图加点</span>
              </button>
              <button
                type="button"
                onClick={() => setShowLabelsInPinTab((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg font-bold inline-flex items-center gap-1 border ${
                  showLabelsInPinTab
                    ? 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                    : 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                }`}
                title="收起其它名称标签可看清建筑地标，精准把圆点拖到准确位置"
              >
                {showLabelsInPinTab ? (
                  <EyeOff className="w-3.5 h-3.5" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
                <span>{showLabelsInPinTab ? '隐藏文字标签' : '显示文字标签'}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setAllowDragPinsInRoadTab((v) => !v);
                  setRoadFromZoneIdx(null);
                }}
                className={`px-2.5 py-1.5 rounded-lg font-bold inline-flex items-center gap-1 border transition-colors ${
                  allowDragPinsInRoadTab
                    ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                    : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                }`}
                title="开启后可在当前清爽视图直接按住任意圆点拖动修改坐标，关联道路会自动跟随"
              >
                <Move className="w-3.5 h-3.5" />
                <span>{allowDragPinsInRoadTab ? '微调点位中（完成点此）' : '修改点位位置'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAllLabelsInRoadTab((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg font-bold inline-flex items-center gap-1 border ${
                  showAllLabelsInRoadTab
                    ? 'bg-teal-700 text-white border-teal-700'
                    : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                }`}
                title="默认收起大标签避免遮挡园路与桥梁；开启可查看所有名称"
              >
                {showAllLabelsInRoadTab ? (
                  <Eye className="w-3.5 h-3.5" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5" />
                )}
                <span>{showAllLabelsInRoadTab ? '隐藏文字标签' : '显示全部点位名'}</span>
              </button>
              <button
                type="button"
                onClick={() => setFocusActiveRoad((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg font-bold inline-flex items-center gap-1 border ${
                  focusActiveRoad
                    ? 'bg-orange-600 text-white border-orange-600'
                    : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                }`}
                title="选中某条道路时淡化无关点位和道路，方便专心沿园路折线"
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>聚焦当前道路</span>
              </button>
              <button
                type="button"
                onClick={() => setShowRoadDurationBadges((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg font-bold inline-flex items-center gap-1 border ${
                  showRoadDurationBadges
                    ? 'bg-white text-teal-800 border-teal-200 hover:bg-teal-50'
                    : 'bg-stone-100 text-stone-500 border-stone-200 hover:bg-stone-200'
                }`}
                title="近距离连接多个点位时可隐藏分钟胶囊，避免与线条和圆点重叠"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>{showRoadDurationBadges ? '隐藏分钟标签' : '显示分钟标签'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowBackboneSkeleton((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg font-bold inline-flex items-center gap-1 border ${
                  showBackboneSkeleton
                    ? 'bg-sky-600 text-white border-sky-600'
                    : 'bg-white text-sky-800 border-sky-200 hover:bg-sky-50'
                }`}
                title="叠加显示已沉淀的蓝色主干道与过桥骨架参考线，避开水面"
              >
                <RouteIcon className="w-3.5 h-3.5" />
                <span>{showBackboneSkeleton ? '隐藏主干道骨架' : '显示主干道骨架'}</span>
              </button>
            </>
          )}

          {/* 缩放与全屏放大 */}
          <div className="inline-flex items-center rounded-lg border border-stone-200 bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setZoomPct((z) => Math.max(100, z - 25))}
              disabled={zoomPct <= 100}
              className="px-2 py-1.5 text-stone-600 hover:bg-stone-50 disabled:opacity-40"
              title="缩小画布"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 font-mono font-bold text-stone-700">{zoomPct}%</span>
            <button
              type="button"
              onClick={() => setZoomPct((z) => Math.min(250, z + 25))}
              disabled={zoomPct >= 250}
              className="px-2 py-1.5 text-stone-600 hover:bg-stone-50 disabled:opacity-40"
              title="放大画布看清园路和桥梁"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsExpanded((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 font-bold inline-flex items-center gap-1"
            title={isExpanded ? '退出全屏画布' : '放大画布精准连线与弯折'}
          >
            {isExpanded ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>收起大图</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                <span>放大画布</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 区块说明横幅 */}
      <div className="px-3 py-1.5 rounded-xl bg-white/95 border border-stone-200 text-[11px] text-stone-600 flex flex-wrap items-center justify-between gap-2">
        <span>
          {activeTab === 'roads'
            ? allowDragPinsInRoadTab
              ? '🖐️ 已开启「修改点位位置」权限：现在可以直接按住地图上任意小圆点拖动放到精准地标（如大门/草坪/作坊/表演场），调好后再点上方「微调点位中」即可切回连线。'
              : roadFromZoneIdx !== null
                ? `🛣️ 已选起点「${zones[roadFromZoneIdx]?.title}」：请点击图上另一个小圆点即可连线（或直接用右侧下拉框选起终点）。`
                : '🛣️ 专属道路连接视图：点击上方「修改点位位置」可直接拖动校准圆点；或在右侧下拉选起点/终点建路，拖动橙线上的「+」沿园路弯折。'
            : pinMode === 'add_pin'
              ? '👆 请直接在地图空白处点击打下新分区点位，随后在右侧完善容量与实地情况。'
              : '📍 拖动编号圆点校准点位坐标；可点「隐藏文字标签」看清地标精准对齐。'}
        </span>
      </div>

      {/* 主工作区：左侧可缩放地图画布 + 右侧专属管理面板 */}
      <div
        className={`grid grid-cols-1 lg:grid-cols-12 gap-3 items-start ${
          isExpanded ? 'flex-1 min-h-0' : ''
        }`}
      >
        <div
          className={`lg:col-span-7 rounded-xl border border-stone-200 bg-stone-100 overflow-auto ${
            isExpanded ? 'h-full max-h-[75vh]' : 'max-h-[540px]'
          }`}
        >
          <div
            ref={canvasRef}
            onClick={handleCanvasClick}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            style={{ width: `${zoomPct}%` }}
            className={`relative select-none origin-top-left ${
              activeTab === 'pins' && pinMode === 'add_pin' ? 'cursor-crosshair' : 'cursor-default'
            }`}
          >
            <img
              src={imageDataUrl}
              alt={mapName}
              draggable={false}
              onLoad={(ev) => {
                const img = ev.currentTarget;
                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                  setAspectRatio(img.naturalWidth / img.naturalHeight);
                }
              }}
              className="w-full h-auto block pointer-events-none"
            />

            {/* 道路连线 SVG 层 */}
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="absolute inset-0 w-full h-full z-10 pointer-events-none"
            >
              {activeTab === 'roads' &&
                showBackboneSkeleton &&
                JIANGNAN_FARM_PARK_BACKBONE.segments.map((seg, segIdx) => {
                  const nA = backboneNodeMap.get(seg.from);
                  const nB = backboneNodeMap.get(seg.to);
                  if (!nA || !nB) return null;
                  return (
                    <line
                      key={`backbone-${segIdx}`}
                      x1={nA.x}
                      y1={nA.y}
                      x2={nB.x}
                      y2={nB.y}
                      stroke={seg.pathType === 'bridge' ? '#f59e0b' : '#0284c7'}
                      strokeOpacity={seg.pathType === 'bridge' ? 0.45 : 0.34}
                      strokeWidth={seg.pathType === 'bridge' ? 0.55 : 0.48}
                      strokeDasharray={seg.pathType === 'bridge' ? '1.3 0.9' : '1.8 1.0'}
                      strokeLinecap="round"
                    />
                  );
                })}
              {roadEdges.map((edge) => {
                const idxA = zoneIndexByTitle.get(normalizeZoneKey(edge.fromZone));
                const idxB = zoneIndexByTitle.get(normalizeZoneKey(edge.toZone));
                if (idxA === undefined || idxB === undefined) return null;
                const pA = zoneCoords[idxA];
                const pB = zoneCoords[idxB];
                const pts = [pA, ...(edge.waypoints || []), pB];
                const d = buildSvgPathD(pts, 'polyline');
                const meta = ROAD_STYLE_META[edge.pathType || 'road'] || ROAD_STYLE_META.road;
                const isSelected = activeTab === 'roads' && selectedEdgeId === edge.id;
                const dimmed =
                  activeTab === 'roads' &&
                  focusActiveRoad &&
                  Boolean(activeEdge) &&
                  !isSelected;

                return (
                  <g
                    key={edge.id}
                    data-annotator-interactive="true"
                    style={{ opacity: dimmed ? 0.25 : 1 }}
                  >
                    <path
                      d={d}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={3.4}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="pointer-events-auto cursor-pointer"
                      onClick={(ev) => handleClickEdgePath(ev, edge)}
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke={isSelected ? '#ffffff' : 'rgba(255,255,255,0.88)'}
                      strokeWidth={isSelected ? 1.55 : 0.9}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke={isSelected ? '#ea580c' : meta.stroke}
                      strokeWidth={isSelected ? 0.95 : 0.5}
                      strokeDasharray={meta.dash}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="pointer-events-auto cursor-pointer"
                      onClick={(ev) => handleClickEdgePath(ev, edge)}
                    />
                  </g>
                );
              })}
            </svg>

            {/* 道路步行时间胶囊徽章 + 选中道路折点编辑控件 */}
            {roadEdges.map((edge) => {
              const idxA = zoneIndexByTitle.get(normalizeZoneKey(edge.fromZone));
              const idxB = zoneIndexByTitle.get(normalizeZoneKey(edge.toZone));
              if (idxA === undefined || idxB === undefined) return null;
              const pA = zoneCoords[idxA];
              const pB = zoneCoords[idxB];
              const pts = [pA, ...(edge.waypoints || []), pB];
              const sample = samplePolylineAtFraction(pts, 0.5, aspectRatio);
              const meta = ROAD_STYLE_META[edge.pathType || 'road'] || ROAD_STYLE_META.road;
              const isSelected = activeTab === 'roads' && selectedEdgeId === edge.id;
              const dimmed =
                activeTab === 'roads' &&
                focusActiveRoad &&
                Boolean(activeEdge) &&
                !isSelected;

              // 沿线段垂直法线偏移时长标签，避开线条本体与中点「+」折点把手
              const normalOffsetPx = isSelected ? 18 : 13;
              const normalAngle = sample ? sample.angleRad - Math.PI / 2 : -Math.PI / 2;
              const badgeShiftX = Math.round(Math.cos(normalAngle) * normalOffsetPx);
              const badgeShiftY = Math.round(Math.sin(normalAngle) * normalOffsetPx);

              return (
                <React.Fragment key={`overlay-${edge.id}`}>
                  {sample && showRoadDurationBadges && (
                    <button
                      type="button"
                      data-annotator-interactive="true"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setActiveTab('roads');
                        setSelectedEdgeId(edge.id);
                        setSelectedZoneIdx(null);
                      }}
                      style={{
                        left: `${sample.x}%`,
                        top: `${sample.y}%`,
                        transform: `translate(calc(-50% + ${badgeShiftX}px), calc(-50% + ${badgeShiftY}px))`,
                        opacity: dimmed ? 0.25 : 1,
                      }}
                      className={`absolute z-20 px-1.5 py-0 rounded-full text-[9px] font-bold shadow border transition-transform leading-4 ${
                        isSelected
                          ? 'bg-white/95 text-orange-700 border-orange-400 ring-1 ring-orange-200'
                          : `${meta.badgeBg} border-white`
                      }`}
                      title={`${edge.fromZone} ↔ ${edge.toZone}：步行约 ${edge.walkingMinutes} 分钟`}
                    >
                      {edge.walkingMinutes}分
                    </button>
                  )}

                  {isSelected &&
                    pts.slice(0, -1).map((pt, segIdx) => {
                      const nextPt = pts[segIdx + 1];
                      const midX = (pt.x + nextPt.x) / 2;
                      const midY = (pt.y + nextPt.y) / 2;
                      return (
                        <button
                          key={`${edge.id}-mid-${segIdx}`}
                          type="button"
                          data-annotator-interactive="true"
                          onPointerDown={(ev) =>
                            handleMidpointInsertPointerDown(ev, edge, segIdx, {
                              x: clampPct(midX, 2, 98),
                              y: clampPct(midY, 3, 97),
                            })
                          }
                          style={{ left: `${midX}%`, top: `${midY}%` }}
                          className="absolute -translate-x-1/2 -translate-y-1/2 z-35 w-4 h-4 rounded-full bg-white text-orange-600 border border-orange-500 shadow flex items-center justify-center text-[10px] font-black hover:scale-125 cursor-grab"
                          title="按住拖动或点击添加道路折点，沿园路/桥梁绕行"
                        >
                          +
                        </button>
                      );
                    })}

                  {isSelected &&
                    (edge.waypoints || []).map((wp, wpIdx) => (
                      <button
                        key={`${edge.id}-wp-${wpIdx}`}
                        type="button"
                        data-annotator-interactive="true"
                        onPointerDown={(ev) => handleWaypointPointerDown(ev, edge.id, wpIdx)}
                        onDoubleClick={(ev) => {
                          ev.stopPropagation();
                          updateEdgeField(edge.id, {
                            waypoints: (edge.waypoints || []).filter((_, i) => i !== wpIdx),
                          });
                        }}
                        onContextMenu={(ev) => {
                          ev.preventDefault();
                          ev.stopPropagation();
                          updateEdgeField(edge.id, {
                            waypoints: (edge.waypoints || []).filter((_, i) => i !== wpIdx),
                          });
                        }}
                        style={{ left: `${wp.x}%`, top: `${wp.y}%` }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 z-40 w-3.5 h-3.5 rounded-full bg-orange-500 border-2 border-white shadow cursor-move hover:scale-125"
                        title="拖动调整折点位置；双击或右键删除"
                      />
                    ))}
                </React.Fragment>
              );
            })}

            {/* 分区点位图层：外层改为纯点位坐标锚点 (0×0)，确保圆点圆心 100% 锁死在 (coord.x%, coord.y%) */}
            {zones.map((z, idx) => {
              const coord = zoneCoords[idx];
              const isSelected = activeTab === 'pins' && selectedZoneIdx === idx;
              const isRoadStart = activeTab === 'roads' && roadFromZoneIdx === idx;
              const isActiveRoadEndpoint =
                activeTab === 'roads' &&
                activeEdgeEndKeys.has(normalizeZoneKey(z.title));
              const needsCalibration = z.x === undefined || z.y === undefined;
              const pinColor =
                z.indoorOutdoor === '室内'
                  ? 'bg-blue-600'
                  : z.indoorOutdoor === '半室内'
                    ? 'bg-amber-500'
                    : 'bg-emerald-600';

              if (activeTab === 'roads') {
                const isHovered = hoveredZoneIdx === idx;
                const showName =
                  showAllLabelsInRoadTab || isRoadStart || isActiveRoadEndpoint || isHovered;
                const dimmedPin =
                  focusActiveRoad &&
                  Boolean(activeEdge) &&
                  !isActiveRoadEndpoint &&
                  !isRoadStart &&
                  !isHovered;

                // 近距离两端点自动一上一下反向错开标签，避免相互压盖并遮住中间道路
                let placeLabelAbove = false;
                if (activeEdge && isActiveRoadEndpoint) {
                  const idxFrom = zoneIndexByTitle.get(normalizeZoneKey(activeEdge.fromZone));
                  const idxTo = zoneIndexByTitle.get(normalizeZoneKey(activeEdge.toZone));
                  if (idxFrom !== undefined && idxTo !== undefined) {
                    const peerCoord = idx === idxFrom ? zoneCoords[idxTo] : zoneCoords[idxFrom];
                    placeLabelAbove =
                      coord.y < peerCoord.y || (coord.y === peerCoord.y && idx === idxFrom);
                  }
                }

                return (
                  <div
                    key={`zone-mini-${idx}`}
                    data-annotator-interactive="true"
                    onMouseEnter={() => setHoveredZoneIdx(idx)}
                    onMouseLeave={() => setHoveredZoneIdx((v) => (v === idx ? null : v))}
                    style={{
                      left: `${coord.x}%`,
                      top: `${coord.y}%`,
                      opacity: dimmedPin ? 0.35 : 1,
                    }}
                    className={`absolute w-0 h-0 ${
                      isRoadStart || isActiveRoadEndpoint || isHovered ? 'z-40' : 'z-25'
                    }`}
                  >
                    <button
                      type="button"
                      onPointerDown={(ev) => handleZonePinPointerDown(ev, idx)}
                      className={`absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow transition-transform flex items-center justify-center ${
                        allowDragPinsInRoadTab
                          ? 'cursor-grab active:cursor-grabbing ring-2 ring-amber-300'
                          : 'cursor-crosshair'
                      } ${
                        isRoadStart
                          ? 'w-4.5 h-4.5 bg-teal-600 text-white text-[9px] font-black ring-4 ring-teal-300 scale-115'
                          : isActiveRoadEndpoint
                            ? 'w-4 h-4 bg-orange-600 text-white text-[8px] font-black ring-2 ring-orange-200'
                            : allowDragPinsInRoadTab
                              ? `w-3.5 h-3.5 ${pinColor} hover:scale-150`
                              : `w-3 h-3 ${pinColor} hover:scale-150`
                      }`}
                      title={
                        allowDragPinsInRoadTab
                          ? `按住拖动微调位置：${idx + 1}. ${z.title}（${coord.x}%, ${coord.y}%）`
                          : `点击连线：${idx + 1}. ${z.title}`
                      }
                    >
                      {(isRoadStart || isActiveRoadEndpoint) && <span>{idx + 1}</span>}
                    </button>
                    {showName && (
                      <div
                        className={`absolute left-0 -translate-x-1/2 px-1.5 py-0.5 rounded text-[9px] font-bold whitespace-nowrap shadow-xs pointer-events-none ${
                          placeLabelAbove ? 'bottom-3' : 'top-3'
                        } ${
                          isRoadStart
                            ? 'bg-teal-700 text-white'
                            : isActiveRoadEndpoint
                              ? 'bg-orange-600 text-white'
                              : 'bg-white/95 text-stone-800 border border-stone-200'
                        }`}
                      >
                        {idx + 1}.{z.title}
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <div
                  key={`zone-pin-${idx}`}
                  data-annotator-interactive="true"
                  style={{ left: `${coord.x}%`, top: `${coord.y}%` }}
                  className={`absolute w-0 h-0 ${
                    isSelected ? 'z-40' : 'z-30'
                  }`}
                >
                  {needsCalibration && (
                    <span
                      className="pointer-events-none absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full border-2 border-dashed border-amber-500 animate-pulse"
                      title="来自园区实景设施库，请拖动圆点到实际位置"
                    />
                  )}
                  <button
                    type="button"
                    onPointerDown={(ev) => handleZonePinPointerDown(ev, idx)}
                    className={`absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full text-white text-[11px] font-black border-2 border-white shadow-md flex items-center justify-center transition-transform cursor-grab active:cursor-grabbing ${pinColor} ${
                      isSelected ? 'ring-4 ring-amber-300 scale-115' : 'hover:scale-110'
                    }`}
                    title={`${z.title}（${z.indoorOutdoor} · ${z.capacity}${needsCalibration ? ' · 待拖动校准坐标' : ''}）`}
                  >
                    {idx + 1}
                  </button>
                  {(showLabelsInPinTab || isSelected || needsCalibration) && (
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setSelectedZoneIdx(idx);
                        setSelectedEdgeId(null);
                      }}
                      className={`absolute left-0 top-3.5 -translate-x-1/2 px-1.5 py-0.5 rounded bg-white/95 border text-[10px] font-bold whitespace-nowrap shadow-xs max-w-[130px] truncate ${
                        isSelected
                          ? 'border-amber-500 text-amber-900'
                          : needsCalibration
                            ? 'border-amber-300 text-amber-900'
                            : 'border-stone-200 text-stone-800'
                      }`}
                    >
                      {needsCalibration && (
                        <span className="text-[9px] text-amber-700 mr-0.5">[待定位]</span>
                      )}
                      {z.title || `分区 ${idx + 1}`}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 右侧面板：按所属区块独立呈现 */}
        <div
          className={`lg:col-span-5 rounded-xl border border-stone-200 bg-white p-3 space-y-3 overflow-y-auto ${
            isExpanded ? 'h-full max-h-[75vh]' : 'max-h-[540px]'
          }`}
        >
          {activeTab === 'roads' ? (
            <div className="space-y-3">
              {/* 0. 蓝色主干道骨架网与耗时自动补全 */}
              <div className="p-2.5 rounded-xl bg-sky-50/80 border border-sky-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-extrabold text-sky-950 text-xs flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-sky-700" />
                    <span>主干道防穿水路网与耗时自动标定</span>
                  </div>
                  <span className="text-[10px] font-bold text-sky-800 bg-white border border-sky-200 px-1.5 py-0.5 rounded-full">
                    步速 {calibratedMinutesPerUnit.toFixed(3)} 分/%
                  </span>
                </div>
                <p className="text-[11px] text-sky-900/90 leading-relaxed">
                  已内置园区蓝色主干道与过桥拓扑（不跨天鹅湖/水池水面）。点击下方按钮将完整保留您已录入的{' '}
                  <strong>{roadEdges.length}</strong> 条实测道路与分钟数，并按实测步速自动补全其余点位间的真实道路与预计分钟数。
                </p>
                <button
                  type="button"
                  disabled={zones.length < 2}
                  onClick={handleAutoCompleteBackboneRoads}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>按蓝色主干道一键补全点位路网与耗时</span>
                </button>
                {backboneSyncTip && (
                  <p className="text-[10px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1">
                    {backboneSyncTip}
                  </p>
                )}
              </div>

              {/* 1. 下拉快速创建真实道路（不遮挡也能秒建） */}
              <div className="p-2.5 rounded-xl bg-teal-50/70 border border-teal-200 space-y-2">
                <div className="font-extrabold text-teal-950 text-xs flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5 text-teal-700" />
                  <span>快速选择起终点建立真实道路</span>
                </div>
                {zones.length < 2 ? (
                  <p className="text-[11px] text-stone-500">请先至少保留 2 个功能分区再连接道路。</p>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <label className="block text-[10px] font-bold text-stone-600 mb-0.5">
                          起点分区
                        </label>
                        <select
                          value={newRoadFromIdx}
                          onChange={(e) => setNewRoadFromIdx(Number(e.target.value))}
                          className="w-full px-2 py-1.5 rounded-lg border border-stone-200 bg-white text-[11px] font-semibold"
                        >
                          {zones.map((z, i) => (
                            <option key={i} value={i}>
                              {i + 1}. {z.title}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-stone-600 mb-0.5">
                          终点分区
                        </label>
                        <select
                          value={newRoadToIdx}
                          onChange={(e) => setNewRoadToIdx(Number(e.target.value))}
                          className="w-full px-2 py-1.5 rounded-lg border border-stone-200 bg-white text-[11px] font-semibold"
                        >
                          {zones.map((z, i) => (
                            <option key={i} value={i}>
                              {i + 1}. {z.title}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="grid grid-cols-12 gap-1.5 items-end">
                      <div className="col-span-4">
                        <label className="block text-[10px] font-bold text-stone-600 mb-0.5">
                          步行(分钟)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={newRoadMinutes}
                          onChange={(e) =>
                            setNewRoadMinutes(Math.max(1, Math.min(60, Number(e.target.value) || 1)))
                          }
                          className="w-full px-2 py-1.5 rounded-lg border border-stone-200 bg-white text-[11px] font-bold text-center"
                        />
                      </div>
                      <div className="col-span-4">
                        <label className="block text-[10px] font-bold text-stone-600 mb-0.5">
                          通道类型
                        </label>
                        <select
                          value={newRoadType}
                          onChange={(e) => setNewRoadType(e.target.value as ParkMapRoadPathType)}
                          className="w-full px-1.5 py-1.5 rounded-lg border border-stone-200 bg-white text-[11px] font-semibold"
                        >
                          <option value="road">园路主干道</option>
                          <option value="bridge">过桥通道</option>
                          <option value="indoor">室内连廊</option>
                        </select>
                      </div>
                      <div className="col-span-4">
                        <button
                          type="button"
                          disabled={newRoadFromIdx === newRoadToIdx}
                          onClick={() =>
                            createOrSelectRoadBetween(
                              newRoadFromIdx,
                              newRoadToIdx,
                              newRoadMinutes,
                              newRoadType
                            )
                          }
                          className="w-full px-2 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold disabled:opacity-40"
                        >
                          建立并弯折
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* 2. 当前选中道路精细编辑卡 */}
              {activeEdge ? (
                <div className="p-2.5 rounded-xl border border-orange-200 bg-orange-50/30 space-y-2.5">
                  <div className="flex items-center justify-between border-b border-orange-100 pb-2">
                    <div>
                      <span className="text-[10px] font-bold text-orange-800 bg-orange-100 px-2 py-0.5 rounded-full">
                        正在编辑道路
                      </span>
                      <h5 className="text-xs font-extrabold text-stone-900 mt-1">
                        {activeEdge.fromZone} ↔ {activeEdge.toZone}
                      </h5>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedEdgeId(null)}
                      className="p-1 text-stone-400 hover:text-stone-700"
                      title="取消高亮"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div>
                    <label className="block font-bold text-stone-700 mb-1 flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-teal-700" />
                      <span>实际团队步行时间（分钟）</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        max={60}
                        value={activeEdge.walkingMinutes}
                        onChange={(e) =>
                          updateEdgeField(activeEdge.id, {
                            walkingMinutes: Math.max(1, Math.min(60, Number(e.target.value) || 1)),
                          })
                        }
                        className="w-20 px-2.5 py-1 rounded-lg border border-stone-200 bg-white font-bold text-center"
                      />
                      <div className="flex flex-wrap gap-1">
                        {[2, 4, 6, 8, 12].map((mins) => (
                          <button
                            key={mins}
                            type="button"
                            onClick={() => updateEdgeField(activeEdge.id, { walkingMinutes: mins })}
                            className={`px-2 py-1 rounded-md text-[10px] font-bold border ${
                              activeEdge.walkingMinutes === mins
                                ? 'bg-teal-700 text-white border-teal-700'
                                : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
                            }`}
                          >
                            {mins}分
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-stone-700 mb-1">通道类型</label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['road', 'bridge', 'indoor'] as ParkMapRoadPathType[]).map((pt) => (
                        <button
                          key={pt}
                          type="button"
                          onClick={() => updateEdgeField(activeEdge.id, { pathType: pt })}
                          className={`px-2 py-1 rounded-lg border text-[11px] font-bold ${
                            (activeEdge.pathType || 'road') === pt
                              ? 'bg-teal-700 text-white border-teal-700'
                              : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                          }`}
                        >
                          {ROAD_STYLE_META[pt].label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-stone-700 mb-1">
                      实况路况与绕行备注
                    </label>
                    <textarea
                      rows={2}
                      value={activeEdge.note || ''}
                      onChange={(e) => updateEdgeField(activeEdge.id, { note: e.target.value })}
                      placeholder="例如：沿妙丰公路侧步道绕湖向南过桥，不可直接穿湖"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-orange-100">
                    <span className="text-[11px] text-stone-600">
                      折点：<strong>{(activeEdge.waypoints || []).length}</strong> 个
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={(activeEdge.waypoints || []).length === 0}
                        onClick={() =>
                          updateEdgeField(activeEdge.id, {
                            waypoints: (activeEdge.waypoints || []).slice(0, -1),
                          })
                        }
                        className="px-2 py-1 rounded-lg border border-amber-200 bg-white text-amber-800 font-semibold hover:bg-amber-50 disabled:opacity-40 inline-flex items-center gap-0.5"
                      >
                        <Minus className="w-3 h-3" />
                        <span>减折点</span>
                      </button>
                      <button
                        type="button"
                        disabled={(activeEdge.waypoints || []).length === 0}
                        onClick={() => updateEdgeField(activeEdge.id, { waypoints: [] })}
                        className="px-2 py-1 rounded-lg border border-stone-200 bg-white text-stone-600 font-semibold hover:bg-stone-50 disabled:opacity-40 inline-flex items-center gap-0.5"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>拉直</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onRoadEdgesChange(roadEdges.filter((e) => e.id !== activeEdge.id));
                          setSelectedEdgeId(null);
                        }}
                        className="px-2 py-1 rounded-lg border border-red-200 bg-white text-red-600 font-bold hover:bg-red-50 inline-flex items-center gap-0.5"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>删路</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-200 text-[11px] text-stone-600">
                  在上方下拉建立道路，或直接在左侧地图点击两个小圆点建路，即可拖动白色「+」号沿园路和桥梁弯折。
                </div>
              )}

              {/* 3. 已建道路清单 */}
              <div className="space-y-1.5">
                <div className="font-bold text-stone-700 text-[11px] flex items-center justify-between">
                  <span className="inline-flex items-center gap-1">
                    <Footprints className="w-3.5 h-3.5 text-teal-700" />
                    <span>已连线真实道路（{roadEdges.length} 条）</span>
                  </span>
                </div>
                {roadEdges.length === 0 ? (
                  <p className="text-[11px] text-stone-400 py-2">
                    暂无连线道路，请先使用上方下拉或点击地图小圆点建立第一条道路。
                  </p>
                ) : (
                  <div className="space-y-1">
                    {roadEdges.map((edge) => {
                      const active = edge.id === selectedEdgeId;
                      const meta = ROAD_STYLE_META[edge.pathType || 'road'] || ROAD_STYLE_META.road;
                      return (
                        <button
                          key={edge.id}
                          type="button"
                          onClick={() => setSelectedEdgeId(edge.id)}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center justify-between gap-2 transition-colors ${
                            active
                              ? 'bg-orange-50 border-orange-400 text-orange-950'
                              : 'bg-stone-50/70 border-stone-200 hover:bg-teal-50/60'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-bold truncate">
                              {edge.fromZone} ↔ {edge.toZone}
                            </div>
                            <div className="text-[10px] text-stone-500">
                              {meta.label} · {(edge.waypoints || []).length} 个折点
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded-full bg-white border border-teal-200 text-teal-800 font-bold shrink-0">
                            {edge.walkingMinutes}分
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              {zones.length > 0 && (
                <div className="pb-2 border-b border-stone-100 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-bold text-stone-500">
                    <span>全部点位快速切换（含设施库同步，{zones.length} 个）</span>
                    {zones.some((z) => z.x === undefined || z.y === undefined) && (
                      <span className="text-amber-700">橙点为待拖动校准坐标</span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                    {zones.map((z, idx) => {
                      const isCurrent = selectedZoneIdx === idx;
                      const uncalibrated = z.x === undefined || z.y === undefined;
                      return (
                        <button
                          key={`quick-zone-${idx}`}
                          type="button"
                          onClick={() => {
                            setSelectedZoneIdx(idx);
                            setSelectedEdgeId(null);
                          }}
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold inline-flex items-center gap-1 transition-colors ${
                            isCurrent
                              ? 'bg-[#183325] text-white border-[#183325]'
                              : uncalibrated
                                ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                                : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-emerald-50'
                          }`}
                        >
                          {uncalibrated && (
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                          )}
                          <span>
                            {idx + 1}. {z.title || `分区 ${idx + 1}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeZone && selectedZoneIdx !== null ? (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-stone-100 pb-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-emerald-700 text-white text-[10px] font-black flex items-center justify-center">
                        {selectedZoneIdx + 1}
                      </span>
                      <span className="font-extrabold text-stone-900 text-xs">点位实况描述</span>
                      {activeZone.x === undefined || activeZone.y === undefined ? (
                        <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold">
                          来自设施库 · 请拖动校准坐标
                        </span>
                      ) : (
                        activeZoneCoord && (
                          <span className="text-[10px] font-mono text-stone-400">
                            ({activeZoneCoord.x}%, {activeZoneCoord.y}%)
                          </span>
                        )
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('roads');
                        setRoadFromZoneIdx(selectedZoneIdx);
                        setNewRoadFromIdx(selectedZoneIdx);
                      }}
                      className="px-2 py-1 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 font-bold text-[10px] hover:bg-teal-100 inline-flex items-center gap-1"
                    >
                      <CornerDownRight className="w-3 h-3" />
                      <span>去连接真实道路</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="col-span-2">
                      <label className="block font-bold text-stone-700 mb-0.5">点位/分区名称</label>
                      <input
                        type="text"
                        value={activeZone.title}
                        onChange={(e) => updateZoneField(selectedZoneIdx, { title: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200 font-bold"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-stone-700 mb-0.5">空间属性</label>
                      <select
                        value={activeZone.indoorOutdoor}
                        onChange={(e) =>
                          updateZoneField(selectedZoneIdx, {
                            indoorOutdoor: e.target.value as ParkMapZoneEditable['indoorOutdoor'],
                          })
                        }
                        className="w-full px-2 py-1.5 rounded-lg border border-stone-200 bg-white font-semibold"
                      >
                        <option value="户外">户外</option>
                        <option value="室内">室内（可避雨/避暑）</option>
                        <option value="半室内">半室内（有顶棚）</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold text-stone-700 mb-0.5">单批承载人数</label>
                      <input
                        type="text"
                        value={activeZone.capacity}
                        onChange={(e) =>
                          updateZoneField(selectedZoneIdx, { capacity: e.target.value })
                        }
                        placeholder="如：可容60-80人"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-stone-700 mb-0.5">建议停留时长</label>
                      <input
                        type="text"
                        value={activeZone.durationHint}
                        onChange={(e) =>
                          updateZoneField(selectedZoneIdx, { durationHint: e.target.value })
                        }
                        placeholder="如：45-60 分钟"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-stone-700 mb-0.5">分区分类</label>
                      <input
                        type="text"
                        value={activeZone.category}
                        onChange={(e) =>
                          updateZoneField(selectedZoneIdx, { category: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block font-bold text-stone-700 mb-0.5">相邻直达分区</label>
                      <input
                        type="text"
                        value={activeZone.adjacentZones}
                        onChange={(e) =>
                          updateZoneField(selectedZoneIdx, { adjacentZones: e.target.value })
                        }
                        placeholder="紧邻或可直达的周边分区名（逗号分隔）"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block font-bold text-stone-700 mb-0.5">
                        实际情况详细描述（供 AI 准确排期与避坑）
                      </label>
                      <textarea
                        rows={3}
                        value={activeZone.content}
                        onChange={(e) =>
                          updateZoneField(selectedZoneIdx, { content: e.target.value })
                        }
                        placeholder="请填写真实情况：如遮阳避雨条件、桌椅/电源/洗手间配套、地面路况、高峰期拥堵等"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-1 border-t border-stone-100">
                    <button
                      type="button"
                      onClick={() => {
                        const removedTitle = activeZone.title;
                        onZonesChange(zones.filter((_, i) => i !== selectedZoneIdx));
                        onRoadEdgesChange(
                          roadEdges.filter(
                            (e) =>
                              normalizeZoneKey(e.fromZone) !== normalizeZoneKey(removedTitle) &&
                              normalizeZoneKey(e.toZone) !== normalizeZoneKey(removedTitle)
                          )
                        );
                        setSelectedZoneIdx(zones.length > 1 ? 0 : null);
                      }}
                      className="px-2.5 py-1 rounded-lg text-red-600 hover:bg-red-50 font-semibold inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>移除该打点分区</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 text-stone-600 space-y-1">
                  <div className="font-bold text-stone-800 flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-emerald-700" />
                    <span>点位打点与实况说明</span>
                  </div>
                  <p className="text-[11px]">
                    点击地图上的圆点或上方点位标签可编辑实地情况；如需连接园路与过桥通道，请切换到上方「2. 真实道路连接」区块。
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );

  if (isExpanded) {
    return (
      <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
        <div className="w-full max-w-[95vw] h-[90vh] overflow-hidden">{content}</div>
      </div>
    );
  }

  return content;
}
