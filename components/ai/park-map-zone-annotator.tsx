'use client';

import React, { useMemo, useRef, useState } from 'react';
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
} from 'lucide-react';
import {
  buildSvgPathD,
  inferZoneCoordinates,
  samplePolylineAtFraction,
  type ParkMapRoadEdge,
  type ParkMapRoadPathType,
  type Point2D,
} from '@/lib/park-map-route';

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
  onZonesChange: (nextZones: ParkMapZoneEditable[]) => void;
  onRoadEdgesChange: (nextEdges: ParkMapRoadEdge[]) => void;
};

type AnnotatorMode = 'move' | 'add_pin' | 'draw_road';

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
    label: '园区主干道/步道',
    stroke: '#0d9488',
    badgeBg: 'bg-teal-600 text-white',
  },
  bridge: {
    label: '过桥/涉水绕行通道',
    stroke: '#d97706',
    dash: '4.5 2.5',
    badgeBg: 'bg-amber-600 text-white',
  },
  indoor: {
    label: '室内连廊/檐下通道',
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
  onZonesChange,
  onRoadEdgesChange,
}: ParkMapZoneAnnotatorProps) {
  const [mode, setMode] = useState<AnnotatorMode>('move');
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [selectedZoneIdx, setSelectedZoneIdx] = useState<number | null>(
    zones.length > 0 ? 0 : null
  );
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [roadFromZoneIdx, setRoadFromZoneIdx] = useState<number | null>(null);
  const [aspectRatio, setAspectRatio] = useState<number>(1.35);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const zonesRef = useRef(zones);
  zonesRef.current = zones;
  const roadEdgesRef = useRef(roadEdges);
  roadEdgesRef.current = roadEdges;

  // 计算每个分区的显示坐标（若缺少坐标则用方位推断，确保所有点位都能可视化展示）
  const zoneCoords = useMemo(() => {
    return zones.map((z, idx) => inferZoneCoordinates(z, idx, zones.length));
  }, [zones]);

  const zoneIndexByTitle = useMemo(() => {
    const map = new Map<string, number>();
    zones.forEach((z, idx) => {
      const k = normalizeZoneKey(z.title);
      if (k) map.set(k, idx);
    });
    return map;
  }, [zones]);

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

    // 若重命名了分区，同步更新关联的道路节点名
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

  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!canvasRef.current) return;
    if ((e.target as HTMLElement).closest('[data-annotator-interactive="true"]')) {
      return;
    }

    if (mode === 'add_pin') {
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

    // 在选中某条道路的情况下点击地图道路区域或线条时：仅当直接点击线段才插点，否则取消空点击
    if (mode === 'draw_road' && roadFromZoneIdx !== null) {
      setRoadFromZoneIdx(null);
    }
  };

  const handleClickEdgePath = (e: React.MouseEvent<SVGElement>, edge: ParkMapRoadEdge) => {
    e.stopPropagation();
    if (selectedEdgeId !== edge.id || !canvasRef.current) {
      setSelectedEdgeId(edge.id);
      setSelectedZoneIdx(null);
      return;
    }

    // 已选中道路时点击线条：在该处插入道路折点以沿真实园路/桥梁绕行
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
    if (mode === 'draw_road') {
      if (roadFromZoneIdx === null) {
        setRoadFromZoneIdx(idx);
        setSelectedZoneIdx(idx);
        setSelectedEdgeId(null);
      } else if (roadFromZoneIdx === idx) {
        setRoadFromZoneIdx(null);
      } else {
        const fromZone = zones[roadFromZoneIdx];
        const toZone = zones[idx];
        const k1 = normalizeZoneKey(fromZone.title);
        const k2 = normalizeZoneKey(toZone.title);

        const existing = roadEdges.find((edge) => {
          const ek1 = normalizeZoneKey(edge.fromZone);
          const ek2 = normalizeZoneKey(edge.toZone);
          return (ek1 === k1 && ek2 === k2) || (ek1 === k2 && ek2 === k1);
        });

        if (existing) {
          setSelectedEdgeId(existing.id);
          setSelectedZoneIdx(null);
        } else {
          const mins = computeDistanceMinutes(zoneCoords[roadFromZoneIdx], zoneCoords[idx]);
          const newEdge: ParkMapRoadEdge = {
            id: `road-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            fromZone: fromZone.title.trim(),
            toZone: toZone.title.trim(),
            walkingMinutes: mins,
            pathType: 'road',
            note: '',
            waypoints: [],
          };
          onRoadEdgesChange([...roadEdges, newEdge]);
          setSelectedEdgeId(newEdge.id);
          setSelectedZoneIdx(null);
        }
        setRoadFromZoneIdx(null);
      }
      return;
    }

    // 拖拽调整点位坐标
    setSelectedZoneIdx(idx);
    setSelectedEdgeId(null);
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

  return (
    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/30 p-3 space-y-3">
      {/* 顶部可视化打点与路网工具栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setMode('move');
              setRoadFromZoneIdx(null);
            }}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 border transition-colors ${
              mode === 'move'
                ? 'bg-[#183325] text-white border-[#183325]'
                : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
            }`}
          >
            <MousePointerClick className="w-3.5 h-3.5" />
            <span>拖拽点位与实况</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('add_pin');
              setRoadFromZoneIdx(null);
            }}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 border transition-colors ${
              mode === 'add_pin'
                ? 'bg-emerald-700 text-white border-emerald-700'
                : 'bg-white text-emerald-800 border-emerald-200 hover:bg-emerald-50'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>点击地图打点</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('draw_road');
              setRoadFromZoneIdx(null);
            }}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 border transition-colors ${
              mode === 'draw_road'
                ? 'bg-teal-700 text-white border-teal-700'
                : 'bg-white text-teal-800 border-teal-200 hover:bg-teal-50'
            }`}
          >
            <RouteIcon className="w-3.5 h-3.5" />
            <span>连线真实道路</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="px-2 py-1 rounded-lg bg-white border border-stone-200 font-semibold text-stone-600">
            {zones.length} 个点位 · {roadEdges.length} 条道路
          </span>
          <div className="inline-flex items-center rounded-lg border border-stone-200 bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setZoomPct((z) => Math.max(100, z - 25))}
              disabled={zoomPct <= 100}
              className="px-2 py-1 text-stone-600 hover:bg-stone-50 disabled:opacity-40"
              title="缩小画布"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 font-mono font-bold text-stone-700">{zoomPct}%</span>
            <button
              type="button"
              onClick={() => setZoomPct((z) => Math.min(225, z + 25))}
              disabled={zoomPct >= 225}
              className="px-2 py-1 text-stone-600 hover:bg-stone-50 disabled:opacity-40"
              title="放大画布便于精准打点与沿路弯折"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 操作提示条 */}
      <div className="px-3 py-1.5 rounded-xl bg-white/90 border border-stone-200 text-[11px] text-stone-600 flex flex-wrap items-center justify-between gap-2">
        <span>
          {mode === 'add_pin'
            ? '👆 请直接在下方地图上点击任意空白处打下新分区点位，随后在右侧完善容量与实地情况。'
            : mode === 'draw_road'
              ? roadFromZoneIdx !== null
                ? `🛣️ 已选起点「${zones[roadFromZoneIdx]?.title}」，请点击地图上另一个点位建立真实步行道路。`
                : '🛣️ 请依次点击地图上的两个分区点位以连接真实可行道路；点击已有道路可拖动中点「+」沿园路与桥梁绕行。'
              : '📍 拖动编号圆点可校准点位坐标；点击道路线可弯折绕过湖泊/建筑并标定步行分钟数。'}
        </span>
        <span className="flex items-center gap-2 text-[10px] text-stone-500 shrink-0">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" /> 户外
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-600 inline-block" /> 室内
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> 半室内
          </span>
        </span>
      </div>

      {/* 主工作区：左侧可缩放地图画布 + 右侧点位/道路实况编辑面板 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        <div className="lg:col-span-7 rounded-xl border border-stone-200 bg-stone-100 overflow-auto max-h-[540px]">
          <div
            ref={canvasRef}
            onClick={handleCanvasClick}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            style={{ width: `${zoomPct}%` }}
            className={`relative select-none origin-top-left ${
              mode === 'add_pin' ? 'cursor-crosshair' : 'cursor-default'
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
              {roadEdges.map((edge) => {
                const idxA = zoneIndexByTitle.get(normalizeZoneKey(edge.fromZone));
                const idxB = zoneIndexByTitle.get(normalizeZoneKey(edge.toZone));
                if (idxA === undefined || idxB === undefined) return null;
                const pA = zoneCoords[idxA];
                const pB = zoneCoords[idxB];
                const pts = [pA, ...(edge.waypoints || []), pB];
                const d = buildSvgPathD(pts, 'polyline');
                const meta = ROAD_STYLE_META[edge.pathType || 'road'] || ROAD_STYLE_META.road;
                const isSelected = selectedEdgeId === edge.id;

                return (
                  <g key={edge.id} data-annotator-interactive="true">
                    {/* 透明加宽点击热区 */}
                    <path
                      d={d}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={3.2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="pointer-events-auto cursor-pointer"
                      onClick={(ev) => handleClickEdgePath(ev, edge)}
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke={isSelected ? '#ffffff' : 'rgba(255,255,255,0.85)'}
                      strokeWidth={isSelected ? 1.8 : 1.15}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke={isSelected ? '#ea580c' : meta.stroke}
                      strokeWidth={isSelected ? 1.05 : 0.65}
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
              const isSelected = selectedEdgeId === edge.id;

              return (
                <React.Fragment key={`overlay-${edge.id}`}>
                  {sample && (
                    <button
                      type="button"
                      data-annotator-interactive="true"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setSelectedEdgeId(edge.id);
                        setSelectedZoneIdx(null);
                      }}
                      style={{ left: `${sample.x}%`, top: `${sample.y}%` }}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 px-1.5 py-0.5 rounded-full text-[9px] font-bold shadow border border-white transition-transform ${
                        isSelected
                          ? 'bg-orange-600 text-white scale-110 ring-2 ring-orange-200'
                          : meta.badgeBg
                      }`}
                      title={`${edge.fromZone} ↔ ${edge.toZone}：步行约 ${edge.walkingMinutes} 分钟（点击编辑道路）`}
                    >
                      {edge.walkingMinutes}分
                    </button>
                  )}

                  {/* 选中道路时显示可拖动折点与中点 + */}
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
                          className="absolute -translate-x-1/2 -translate-y-1/2 z-25 w-4 h-4 rounded-full bg-white text-orange-600 border border-orange-500 shadow flex items-center justify-center text-[10px] font-black hover:scale-125 cursor-grab"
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
                        className="absolute -translate-x-1/2 -translate-y-1/2 z-30 w-3.5 h-3.5 rounded-full bg-orange-500 border-2 border-white shadow cursor-move hover:scale-125"
                        title="拖动调整折点位置；双击或右键删除"
                      />
                    ))}
                </React.Fragment>
              );
            })}

            {/* 分区点位圆点与名称胶囊层 */}
            {zones.map((z, idx) => {
              const coord = zoneCoords[idx];
              const isSelected = selectedZoneIdx === idx;
              const isRoadStart = mode === 'draw_road' && roadFromZoneIdx === idx;
              const needsCalibration = z.x === undefined || z.y === undefined;
              const pinColor =
                z.indoorOutdoor === '室内'
                  ? 'bg-blue-600'
                  : z.indoorOutdoor === '半室内'
                    ? 'bg-amber-500'
                    : 'bg-emerald-600';

              return (
                <div
                  key={`zone-pin-${idx}`}
                  data-annotator-interactive="true"
                  style={{ left: `${coord.x}%`, top: `${coord.y}%` }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 ${
                    isSelected || isRoadStart ? 'z-40' : 'z-30'
                  }`}
                >
                  {needsCalibration && (
                    <span
                      className="pointer-events-none absolute -inset-1 rounded-full border-2 border-dashed border-amber-500 animate-pulse"
                      title="来自园区实景设施库，请拖动圆点到实际位置"
                    />
                  )}
                  <button
                    type="button"
                    onPointerDown={(ev) => handleZonePinPointerDown(ev, idx)}
                    className={`w-6 h-6 rounded-full text-white text-[11px] font-black border-2 border-white shadow-md flex items-center justify-center transition-transform ${pinColor} ${
                      isRoadStart
                        ? 'ring-4 ring-teal-300 scale-125'
                        : isSelected
                          ? 'ring-4 ring-amber-300 scale-115'
                          : 'hover:scale-110'
                    } ${mode === 'draw_road' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}`}
                    title={`${z.title}（${z.indoorOutdoor} · ${z.capacity}${needsCalibration ? ' · 待拖动校准坐标' : ''}）`}
                  >
                    {idx + 1}
                  </button>
                  <button
                    type="button"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setSelectedZoneIdx(idx);
                      setSelectedEdgeId(null);
                    }}
                    className={`mt-0.5 px-1.5 py-0.5 rounded bg-white/95 border text-[10px] font-bold whitespace-nowrap shadow-xs block -translate-x-1/2 left-1/2 relative max-w-[130px] truncate ${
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
                </div>
              );
            })}
          </div>
        </div>

        {/* 右侧：点位/道路实地实况编辑面板 */}
        <div className="lg:col-span-5 rounded-xl border border-stone-200 bg-white p-3 space-y-3 max-h-[540px] overflow-y-auto">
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
                  const isCurrent = selectedZoneIdx === idx && !activeEdge;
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

          {activeEdge ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-stone-100 pb-2">
                <div>
                  <span className="text-[10px] font-bold text-teal-700 bg-teal-50 px-2 py-0.5 rounded-full">
                    真实道路设置
                  </span>
                  <h5 className="text-xs font-extrabold text-stone-900 mt-1">
                    {activeEdge.fromZone} ↔ {activeEdge.toZone}
                  </h5>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedEdgeId(null)}
                  className="p-1 text-stone-400 hover:text-stone-700"
                  title="返回概览"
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
                    className="w-20 px-2.5 py-1.5 rounded-lg border border-stone-200 font-bold text-center"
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
                            : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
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
                      className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold ${
                        (activeEdge.pathType || 'road') === pt
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                      }`}
                    >
                      {pt === 'road' ? '园路主干道' : pt === 'bridge' ? '过桥通道' : '室内连廊'}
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
                  placeholder="例如：沿西门外环湖步道向南过木桥，不可直接穿湖；路面平整可推婴儿车"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200"
                />
              </div>

              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                当前该道路有 <strong>{(activeEdge.waypoints || []).length}</strong> 个折点。可直接点击地图上的橙色线段或拖动白色「+」号沿真实道路/桥梁弯折，双击折点可删除。
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  disabled={(activeEdge.waypoints || []).length === 0}
                  onClick={() => updateEdgeField(activeEdge.id, { waypoints: [] })}
                  className="px-2.5 py-1.5 rounded-lg border border-stone-200 text-stone-600 font-semibold hover:bg-stone-50 disabled:opacity-40 inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>拉直该路段</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onRoadEdgesChange(roadEdges.filter((e) => e.id !== activeEdge.id));
                    setSelectedEdgeId(null);
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-red-200 text-red-600 font-bold hover:bg-red-50 inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>删除道路</span>
                </button>
              </div>
            </div>
          ) : activeZone && selectedZoneIdx !== null ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-stone-100 pb-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="w-5 h-5 rounded-full bg-emerald-700 text-white text-[10px] font-black flex items-center justify-center">
                    {selectedZoneIdx + 1}
                  </span>
                  <span className="font-extrabold text-stone-900 text-xs">
                    点位实况描述
                  </span>
                  {(activeZone.x === undefined || activeZone.y === undefined) ? (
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
                    setMode('draw_road');
                    setRoadFromZoneIdx(selectedZoneIdx);
                  }}
                  className="px-2 py-1 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 font-bold text-[10px] hover:bg-teal-100 inline-flex items-center gap-1"
                >
                  <CornerDownRight className="w-3 h-3" />
                  <span>从此处连线道路</span>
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
                    placeholder="紧邻或可直达的周边分区名（英文/中文逗号分隔）"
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
                    placeholder="请填写真实情况：如遮阳避雨条件、桌椅/电源/洗手间配套、地面路况（泥泞/石板）、噪音/高峰期拥堵、不适合人群等"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200"
                  />
                </div>
              </div>

              {/* 该点位已连线的真实道路 */}
              <div className="pt-2 border-t border-stone-100 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-stone-700 flex items-center gap-1">
                    <Footprints className="w-3.5 h-3.5 text-teal-700" />
                    <span>该点位关联的真实道路</span>
                  </span>
                </div>
                {roadEdges.filter(
                  (e) =>
                    normalizeZoneKey(e.fromZone) === normalizeZoneKey(activeZone.title) ||
                    normalizeZoneKey(e.toZone) === normalizeZoneKey(activeZone.title)
                ).length === 0 ? (
                  <p className="text-[11px] text-stone-400">
                    暂无连线道路，可点击右上角「从此处连线道路」后再点击相邻点位建立道路。
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {roadEdges
                      .filter(
                        (e) =>
                          normalizeZoneKey(e.fromZone) === normalizeZoneKey(activeZone.title) ||
                          normalizeZoneKey(e.toZone) === normalizeZoneKey(activeZone.title)
                      )
                      .map((edge) => {
                        const peer =
                          normalizeZoneKey(edge.fromZone) === normalizeZoneKey(activeZone.title)
                            ? edge.toZone
                            : edge.fromZone;
                        return (
                          <button
                            key={edge.id}
                            type="button"
                            onClick={() => {
                              setSelectedEdgeId(edge.id);
                              setSelectedZoneIdx(null);
                            }}
                            className="px-2 py-1 rounded-lg bg-teal-50 border border-teal-200 text-teal-900 font-semibold text-[11px] hover:bg-teal-100"
                          >
                            → {peer}（{edge.walkingMinutes}分）
                          </button>
                        );
                      })}
                  </div>
                )}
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
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 text-stone-600 space-y-1">
                <div className="font-bold text-stone-800 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-emerald-700" />
                  <span>园区实地打点与路网标定</span>
                </div>
                <p className="text-[11px]">
                  点击左侧地图上的编号点位可编辑实况，或切换「点击地图打点」「连线真实道路」标注不可横跨水域的真实步行路线。
                </p>
              </div>

              {zones.length > 0 && (
                <div>
                  <div className="font-bold text-stone-700 mb-1.5">快速定位点位</div>
                  <div className="flex flex-wrap gap-1.5">
                    {zones.map((z, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setSelectedZoneIdx(idx);
                          setSelectedEdgeId(null);
                        }}
                        className="px-2 py-1 rounded-lg bg-stone-50 border border-stone-200 hover:bg-emerald-50 hover:border-emerald-200 font-semibold text-stone-700 text-[11px]"
                      >
                        {idx + 1}. {z.title}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {roadEdges.length > 0 && (
                <div>
                  <div className="font-bold text-stone-700 mb-1.5">已标定道路 ({roadEdges.length})</div>
                  <div className="space-y-1">
                    {roadEdges.map((edge) => (
                      <button
                        key={edge.id}
                        type="button"
                        onClick={() => {
                          setSelectedEdgeId(edge.id);
                          setSelectedZoneIdx(null);
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg bg-teal-50/50 border border-teal-200 hover:bg-teal-50 text-[11px] flex items-center justify-between"
                      >
                        <span className="font-bold text-stone-800 truncate">
                          {edge.fromZone} ↔ {edge.toZone}
                        </span>
                        <span className="text-teal-800 font-bold shrink-0 ml-2">
                          {edge.walkingMinutes} 分钟
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
