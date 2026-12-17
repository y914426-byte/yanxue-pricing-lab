'use client';

import React, { useId, useRef, useState } from 'react';
import {
  Map as MapIcon,
  Plus,
  RotateCcw,
  Trash2,
  ChevronUp,
  ChevronDown,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Download,
  MousePointerClick,
  Navigation,
  Undo2,
  Redo2,
  Waypoints,
  Spline,
  CornerDownRight,
  X,
  Save,
  Check,
  Minus,
} from 'lucide-react';
import type { PlanMapMarker, PlanMapRouteStyle } from '@/lib/official-doc-export';
import {
  buildSmoothPathPoints,
  buildSvgPathD,
  clearAllWaypoints,
  clearSegmentWaypoints,
  getSegmentPoints,
  insertMarkerAfter,
  insertWaypointOnSegment,
  moveMarkerOrder,
  removeLastWaypointFromSegment,
  removeLastWaypointOverall,
  removeMarkerCleanly,
  removeWaypointFromSegment,
  renderAnnotatedMapToDataUrl,
  samplePolylineAtFraction,
  updateWaypointPosition,
} from '@/lib/park-map-route';

type ParkMapRouteEditorProps = {
  mapImageDataUrl: string;
  mapName: string;
  planTitle: string;
  zones: { title: string }[];
  markers: PlanMapMarker[];
  routeStyle?: PlanMapRouteStyle;
  onChange: (nextMarkers: PlanMapMarker[]) => void;
  onRouteStyleChange?: (style: PlanMapRouteStyle) => void;
  onResetFromSchedule: () => void;
  onSaveRoute?: () => void;
  savingRoute?: boolean;
  routeDirty?: boolean;
  lastSavedAt?: string;
};

type SelectedWaypoint = {
  fromMarkerId: string;
  waypointId: string;
};

type DragState =
  | {
      kind: 'marker';
      id: string;
      container: HTMLDivElement;
    }
  | {
      kind: 'waypoint';
      fromMarkerId: string;
      waypointId: string;
      container: HTMLDivElement;
    };

function clampPct(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val * 10) / 10));
}

function getClientPercent(
  clientX: number,
  clientY: number,
  container: HTMLDivElement
): { x: number; y: number } | null {
  const rect = container.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  return {
    x: ((clientX - rect.left) / rect.width) * 100,
    y: ((clientY - rect.top) / rect.height) * 100,
  };
}

export function ParkMapRouteEditor({
  mapImageDataUrl,
  mapName,
  planTitle,
  zones,
  markers,
  routeStyle,
  onChange,
  onRouteStyleChange,
  onResetFromSchedule,
  onSaveRoute,
  savingRoute = false,
  routeDirty = false,
  lastSavedAt,
}: ParkMapRouteEditorProps) {
  const datalistId = useId();
  const inlineContainerRef = useRef<HTMLDivElement | null>(null);
  const modalContainerRef = useRef<HTMLDivElement | null>(null);
  const markersRef = useRef<PlanMapMarker[]>(markers);
  markersRef.current = markers;

  const [selectedId, setSelectedId] = useState<string | null>(markers[0]?.id ?? null);
  const [selectedWaypoint, setSelectedWaypoint] = useState<SelectedWaypoint | null>(null);
  const [showLabels, setShowLabels] = useState(true);
  const [addMode, setAddMode] = useState(false);
  const [editWaypoints, setEditWaypoints] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [imgRatio, setImgRatio] = useState<number>(1.4);
  const [localRouteStyle, setLocalRouteStyle] = useState<PlanMapRouteStyle>(
    routeStyle ?? 'polyline'
  );
  const [history, setHistory] = useState<{
    past: PlanMapMarker[][];
    future: PlanMapMarker[][];
  }>({ past: [], future: [] });

  const draggingRef = useRef<DragState | null>(null);
  const dragSnapshotRef = useRef<PlanMapMarker[] | null>(null);
  const dragMovedRef = useRef(false);

  const activeRouteStyle: PlanMapRouteStyle = routeStyle ?? localRouteStyle;

  const setActiveRouteStyle = (nextStyle: PlanMapRouteStyle) => {
    setLocalRouteStyle(nextStyle);
    onRouteStyleChange?.(nextStyle);
  };

  const commitMarkers = (nextMarkers: PlanMapMarker[]) => {
    setHistory((h) => ({
      past: [...h.past.slice(-29), markersRef.current],
      future: [],
    }));
    onChange(nextMarkers);
  };

  const handleUndo = () => {
    setHistory((h) => {
      if (h.past.length === 0) return h;
      const previous = h.past[h.past.length - 1];
      onChange(previous);
      setSelectedWaypoint(null);
      return {
        past: h.past.slice(0, -1),
        future: [markersRef.current, ...h.future.slice(0, 29)],
      };
    });
  };

  const handleRedo = () => {
    setHistory((h) => {
      if (h.future.length === 0) return h;
      const next = h.future[0];
      onChange(next);
      setSelectedWaypoint(null);
      return {
        past: [...h.past.slice(-29), markersRef.current],
        future: h.future.slice(1),
      };
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    ) {
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
    } else if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      handleRedo();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedWaypoint) {
      e.preventDefault();
      deleteWaypoint(selectedWaypoint.fromMarkerId, selectedWaypoint.waypointId);
    }
  };

  const totalWaypoints = markers.reduce(
    (sum, m, idx) => (idx < markers.length - 1 ? sum + (m.waypointsToNext?.length ?? 0) : sum),
    0
  );

  const hasValidSelectedWaypoint = Boolean(
    selectedWaypoint &&
      markers.some(
        (m, idx) =>
          idx < markers.length - 1 &&
          m.id === selectedWaypoint.fromMarkerId &&
          m.waypointsToNext?.some((w) => w.id === selectedWaypoint.waypointId)
      )
  );

  const hasValidSelectedMarker = Boolean(
    selectedId && markers.some((m) => m.id === selectedId)
  );

  const updateMarkerField = (id: string, patch: Partial<PlanMapMarker>) => {
    onChange(markers.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  };

  const moveMarker = (idx: number, delta: -1 | 1) => {
    const next = moveMarkerOrder(markers, idx, delta);
    if (next !== markers) {
      setSelectedWaypoint(null);
      commitMarkers(next);
    }
  };

  const removeMarker = (id: string) => {
    const next = removeMarkerCleanly(markers, id);
    setSelectedWaypoint(null);
    if (selectedId === id) {
      setSelectedId(next[0]?.id ?? null);
    }
    commitMarkers(next);
  };

  const insertStopAfter = (afterIndex: number) => {
    const fallbackLoc =
      markers[afterIndex]?.location || zones[0]?.title || '园区点位';
    const { markers: next, markerId } = insertMarkerAfter(markers, afterIndex, fallbackLoc);
    setSelectedWaypoint(null);
    setSelectedId(markerId);
    commitMarkers(next);
  };

  const addMarkerAt = (x: number, y: number) => {
    const { markers: next, markerId } = insertMarkerAfter(
      markers,
      markers.length - 1,
      zones[0]?.title || '园区点位'
    );
    const positioned = next.map((m) =>
      m.id === markerId ? { ...m, x: clampPct(x, 3, 97), y: clampPct(y, 4, 96) } : m
    );
    setSelectedWaypoint(null);
    setSelectedId(markerId);
    setAddMode(false);
    commitMarkers(positioned);
  };

  const addWaypointAt = (
    fromMarkerId: string,
    insertIndex: number,
    point: { x: number; y: number }
  ) => {
    const { markers: next, waypointId } = insertWaypointOnSegment(
      markers,
      fromMarkerId,
      insertIndex,
      point
    );
    setSelectedId(null);
    setSelectedWaypoint({ fromMarkerId, waypointId });
    commitMarkers(next);
  };

  const addOffsetWaypointToSegment = (segIdx: number) => {
    const m1 = markers[segIdx];
    const m2 = markers[segIdx + 1];
    if (!m1 || !m2) return;
    const rawPts = getSegmentPoints(m1, m2);
    const lastIdx = rawPts.length - 2;
    const a = rawPts[lastIdx];
    const b = rawPts[lastIdx + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    // 沿法线轻微偏移，方便用户立刻看见折角并拖拽微调
    const offset = 6;
    const nx = -dy / len;
    const ny = dx / len;
    const midX = clampPct((a.x + b.x) / 2 + nx * offset, 3, 97);
    const midY = clampPct((a.y + b.y) / 2 + ny * offset, 4, 96);
    addWaypointAt(m1.id, lastIdx, { x: midX, y: midY });
  };

  const deleteWaypoint = (fromMarkerId: string, waypointId: string) => {
    const next = removeWaypointFromSegment(markers, fromMarkerId, waypointId);
    if (
      selectedWaypoint &&
      selectedWaypoint.fromMarkerId === fromMarkerId &&
      selectedWaypoint.waypointId === waypointId
    ) {
      setSelectedWaypoint(null);
    }
    commitMarkers(next);
  };

  const handleClearSegment = (fromMarkerId: string) => {
    if (selectedWaypoint?.fromMarkerId === fromMarkerId) {
      setSelectedWaypoint(null);
    }
    commitMarkers(clearSegmentWaypoints(markers, fromMarkerId));
  };

  const handleClearAllWaypoints = () => {
    if (totalWaypoints === 0) return;
    setSelectedWaypoint(null);
    commitMarkers(clearAllWaypoints(markers));
  };

  const handleReduceOneWaypoint = () => {
    if (totalWaypoints === 0) return;
    if (hasValidSelectedWaypoint && selectedWaypoint) {
      deleteWaypoint(selectedWaypoint.fromMarkerId, selectedWaypoint.waypointId);
      return;
    }
    const next = removeLastWaypointOverall(markers, selectedId);
    if (next !== markers) {
      setSelectedWaypoint(null);
      commitMarkers(next);
    }
  };

  const handleReduceSegmentWaypoint = (fromMarkerId: string) => {
    const next = removeLastWaypointFromSegment(markers, fromMarkerId);
    if (next !== markers) {
      setSelectedWaypoint(null);
      commitMarkers(next);
    }
  };

  const handleDeleteSelected = () => {
    if (hasValidSelectedWaypoint && selectedWaypoint) {
      deleteWaypoint(selectedWaypoint.fromMarkerId, selectedWaypoint.waypointId);
    } else if (hasValidSelectedMarker && selectedId) {
      removeMarker(selectedId);
    }
  };

  const handleReset = () => {
    setHistory((h) => ({
      past: [...h.past.slice(-29), markersRef.current],
      future: [],
    }));
    setSelectedWaypoint(null);
    onResetFromSchedule();
  };

  const captureContainerPointer = (container: HTMLDivElement, pointerId: number) => {
    try {
      container.setPointerCapture(pointerId);
    } catch {
      // 忽略不支持 pointer capture 的环境
    }
  };

  const releaseContainerPointer = (container: HTMLDivElement, pointerId: number) => {
    try {
      if (container.hasPointerCapture(pointerId)) {
        container.releasePointerCapture(pointerId);
      }
    } catch {
      // 忽略释放异常
    }
  };

  const handleMapClick = (
    e: React.MouseEvent<HTMLDivElement>,
    container: HTMLDivElement | null
  ) => {
    if (!addMode || !container) return;
    const pt = getClientPercent(e.clientX, e.clientY, container);
    if (!pt) return;
    addMarkerAt(pt.x, pt.y);
  };

  const handlePinPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    id: string,
    container: HTMLDivElement | null
  ) => {
    e.stopPropagation();
    setSelectedId(id);
    setSelectedWaypoint(null);
    if (!container) return;
    captureContainerPointer(container, e.pointerId);
    dragSnapshotRef.current = markersRef.current;
    dragMovedRef.current = false;
    draggingRef.current = { kind: 'marker', id, container };
  };

  const handleWaypointPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    fromMarkerId: string,
    waypointId: string,
    container: HTMLDivElement | null
  ) => {
    e.stopPropagation();
    setSelectedId(null);
    setSelectedWaypoint({ fromMarkerId, waypointId });
    if (!container) return;
    captureContainerPointer(container, e.pointerId);
    dragSnapshotRef.current = markersRef.current;
    dragMovedRef.current = false;
    draggingRef.current = { kind: 'waypoint', fromMarkerId, waypointId, container };
  };

  const handleMidpointPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    fromMarkerId: string,
    insertIndex: number,
    midX: number,
    midY: number,
    container: HTMLDivElement | null
  ) => {
    e.stopPropagation();
    if (!container) return;
    const prevSnapshot = markersRef.current;
    const { markers: next, waypointId } = insertWaypointOnSegment(
      prevSnapshot,
      fromMarkerId,
      insertIndex,
      { x: midX, y: midY }
    );
    setSelectedId(null);
    setSelectedWaypoint({ fromMarkerId, waypointId });
    onChange(next);
    // 将指针捕获绑定在持久存在的容器上，防止中点按钮卸载后拖拽中断
    captureContainerPointer(container, e.pointerId);
    dragSnapshotRef.current = prevSnapshot;
    dragMovedRef.current = true;
    draggingRef.current = { kind: 'waypoint', fromMarkerId, waypointId, container };
  };

  const handleContainerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = draggingRef.current;
    if (!drag) return;
    const pt = getClientPercent(e.clientX, e.clientY, drag.container);
    if (!pt) return;
    dragMovedRef.current = true;

    if (drag.kind === 'marker') {
      const cx = clampPct(pt.x, 3, 97);
      const cy = clampPct(pt.y, 4, 96);
      onChange(
        markersRef.current.map((m) => (m.id === drag.id ? { ...m, x: cx, y: cy } : m))
      );
    } else {
      onChange(
        updateWaypointPosition(
          markersRef.current,
          drag.fromMarkerId,
          drag.waypointId,
          pt.x,
          pt.y
        )
      );
    }
  };

  const handleContainerPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = draggingRef.current;
    if (!drag) return;
    releaseContainerPointer(drag.container, e.pointerId);
    if (dragMovedRef.current && dragSnapshotRef.current) {
      const snapshot = dragSnapshotRef.current;
      setHistory((h) => ({
        past: [...h.past.slice(-29), snapshot],
        future: [],
      }));
    }
    draggingRef.current = null;
    dragSnapshotRef.current = null;
    dragMovedRef.current = false;
  };

  const handleDownloadAnnotatedPng = async () => {
    setDownloading(true);
    try {
      const dataUrl = await renderAnnotatedMapToDataUrl(
        mapImageDataUrl,
        markers,
        planTitle,
        activeRouteStyle
      );
      const link = document.createElement('a');
      const safeName = (planTitle || mapName || '园区研学路线图')
        .replace(/[\\/:*?"<>|]/g, '_')
        .slice(0, 50);
      link.href = dataUrl;
      link.download = `${safeName}-路线标注图.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      setDownloading(false);
    }
  };

  const renderToolbar = (isModal: boolean) => (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
      <button
        type="button"
        onClick={() => setAddMode((v) => !v)}
        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-bold transition-colors ${
          addMode
            ? 'bg-amber-600 text-white border-amber-600'
            : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
        }`}
      >
        <MousePointerClick className="w-3.5 h-3.5" />
        <span>{addMode ? '请在图上点击放置点位…' : '点击地图加点'}</span>
      </button>

      <button
        type="button"
        onClick={() => setEditWaypoints((v) => !v)}
        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-bold transition-colors ${
          editWaypoints
            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
            : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
        }`}
        title="开启后可点击线路或拖动中点「+」添加折点，双击/右键折点可删除"
      >
        <Waypoints className="w-3.5 h-3.5" />
        <span>{editWaypoints ? '折线编辑:开' : '折线编辑:关'}</span>
      </button>

      <div
        className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-0.5"
        role="group"
        aria-label="路线样式"
      >
        <button
          type="button"
          onClick={() => setActiveRouteStyle('polyline')}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold transition-colors ${
            activeRouteStyle === 'polyline'
              ? 'bg-white text-[#183325] shadow-xs'
              : 'text-stone-500 hover:text-stone-800'
          }`}
        >
          <CornerDownRight className="w-3 h-3" />
          <span>折线</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveRouteStyle('smooth')}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold transition-colors ${
            activeRouteStyle === 'smooth'
              ? 'bg-white text-[#183325] shadow-xs'
              : 'text-stone-500 hover:text-stone-800'
          }`}
        >
          <Spline className="w-3 h-3" />
          <span>曲线</span>
        </button>
      </div>

      <div className="inline-flex items-center rounded-lg border border-stone-200 bg-white overflow-hidden">
        <button
          type="button"
          disabled={history.past.length === 0}
          onClick={handleUndo}
          className="inline-flex items-center gap-1 px-2 py-1 text-stone-700 hover:bg-stone-50 disabled:opacity-35"
          title="撤销上一步操作 (Ctrl+Z)"
        >
          <Undo2 className="w-3.5 h-3.5" />
          <span>撤销</span>
        </button>
        <div className="w-px h-4 bg-stone-200" />
        <button
          type="button"
          disabled={history.future.length === 0}
          onClick={handleRedo}
          className="inline-flex items-center gap-1 px-2 py-1 text-stone-700 hover:bg-stone-50 disabled:opacity-35"
          title="重做 (Ctrl+Y)"
        >
          <Redo2 className="w-3.5 h-3.5" />
          <span>重做</span>
        </button>
      </div>

      <button
        type="button"
        disabled={!hasValidSelectedWaypoint && !hasValidSelectedMarker}
        onClick={handleDeleteSelected}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-200 font-semibold text-stone-700 disabled:opacity-35"
        title="删除当前选中的折点或编号点位"
      >
        <Trash2 className="w-3.5 h-3.5" />
        <span>{hasValidSelectedWaypoint ? '删除选中折点' : '删除选中点位'}</span>
      </button>

      <button
        type="button"
        disabled={totalWaypoints === 0}
        onClick={handleReduceOneWaypoint}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 bg-white hover:bg-amber-50 hover:text-amber-800 hover:border-amber-200 font-semibold text-stone-700 disabled:opacity-35"
        title="每次减少 1 个折点（若已选中某个折点则优先删除它，否则从后往前逐个移除）"
      >
        <Minus className="w-3.5 h-3.5" />
        <span>减少折点</span>
      </button>

      <button
        type="button"
        disabled={totalWaypoints === 0}
        onClick={handleClearAllWaypoints}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 font-semibold text-stone-700 disabled:opacity-35"
        title="清除全部中间折点，恢复直线连接"
      >
        <span>全部拉直{totalWaypoints > 0 ? `(${totalWaypoints})` : ''}</span>
      </button>

      <button
        type="button"
        onClick={() => setShowLabels((v) => !v)}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 font-semibold text-stone-700"
      >
        {showLabels ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        <span>{showLabels ? '隐藏标签' : '显示标签'}</span>
      </button>

      <button
        type="button"
        onClick={handleReset}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 font-semibold text-stone-700"
        title="按时间轴恢复默认自动标注"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        <span>重置默认</span>
      </button>

      {!isModal ? (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 font-semibold text-stone-700"
        >
          <Maximize2 className="w-3.5 h-3.5" />
          <span>放大标注</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setExpanded(false)}
          className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#183325] text-white font-bold"
        >
          <Minimize2 className="w-3.5 h-3.5" />
          <span>完成收起</span>
        </button>
      )}

      <button
        type="button"
        disabled={downloading}
        onClick={() => void handleDownloadAnnotatedPng()}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#183325] hover:bg-[#234935] text-white font-bold disabled:opacity-50"
      >
        <Download className="w-3.5 h-3.5" />
        <span>{downloading ? '合成中…' : '导出路线图'}</span>
      </button>

      {onSaveRoute && (
        <button
          type="button"
          disabled={savingRoute}
          onClick={onSaveRoute}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-bold transition-colors disabled:opacity-50 ${
            routeDirty
              ? 'bg-amber-600 hover:bg-amber-700 text-white border-amber-600 shadow-xs'
              : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
          }`}
          title={
            lastSavedAt
              ? `最近保存于 ${lastSavedAt}`
              : '保存当前路线点位与折线修改，方便随时查看'
          }
        >
          {routeDirty || savingRoute ? (
            <Save className="w-3.5 h-3.5" />
          ) : (
            <Check className="w-3.5 h-3.5" />
          )}
          <span>
            {savingRoute ? '保存中…' : routeDirty ? '保存路线 *' : '已保存路线'}
          </span>
        </button>
      )}
    </div>
  );

  const renderMapViewport = (
    containerRef: React.RefObject<HTMLDivElement | null>,
    isModal = false
  ) => (
    <div
      ref={containerRef}
      onClick={(e) => handleMapClick(e, containerRef.current)}
      onPointerMove={handleContainerPointerMove}
      onPointerUp={handleContainerPointerUp}
      onPointerCancel={handleContainerPointerUp}
      className={`relative w-full overflow-hidden rounded-xl border border-stone-200 bg-stone-100 select-none touch-none ${
        addMode ? 'cursor-crosshair ring-2 ring-amber-400' : ''
      } ${isModal ? 'max-h-[68vh]' : ''}`}
    >
      <img
        src={mapImageDataUrl}
        alt={mapName}
        draggable={false}
        onLoad={(e) => {
          const img = e.currentTarget;
          if (img.naturalWidth && img.naturalHeight) {
            setImgRatio(img.naturalWidth / img.naturalHeight);
          }
        }}
        className={`w-full h-auto block pointer-events-none ${
          isModal ? 'max-h-[68vh] object-contain mx-auto' : ''
        }`}
      />

      {/* 路线动线矢量层（支持多折点折线/平滑曲线 + 点击线路直接加折点） */}
      {markers.length >= 2 && (
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
        >
          {markers.slice(0, -1).map((m1, idx) => {
            const m2 = markers[idx + 1];
            const rawPts = getSegmentPoints(m1, m2);
            const pathD = buildSvgPathD(rawPts, activeRouteStyle);
            return (
              <g key={`${m1.id}-${m2.id}`}>
                <path
                  d={pathD}
                  fill="none"
                  stroke="rgba(255,255,255,0.9)"
                  strokeWidth="6"
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={pathD}
                  fill="none"
                  stroke="#059669"
                  strokeWidth="3"
                  strokeDasharray="6 4"
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {editWaypoints &&
                  !addMode &&
                  rawPts.slice(0, -1).map((a, subIdx) => {
                    const b = rawPts[subIdx + 1];
                    return (
                      <line
                        key={`hit-${m1.id}-${subIdx}`}
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        stroke="transparent"
                        strokeWidth="18"
                        vectorEffect="non-scaling-stroke"
                        className="pointer-events-auto cursor-copy"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!containerRef.current) return;
                          const pt = getClientPercent(
                            e.clientX,
                            e.clientY,
                            containerRef.current
                          );
                          if (!pt) return;
                          addWaypointAt(m1.id, subIdx, pt);
                        }}
                      >
                        <title>{`点击在路段 ${m1.order}→${m2.order} 添加折点`}</title>
                      </line>
                    );
                  })}
              </g>
            );
          })}
        </svg>
      )}

      {/* 方向箭头徽标（沿实际折线/曲线总弧长 58% 处定位并切线对齐） */}
      {markers.length >= 2 &&
        markers.slice(0, -1).map((m1, idx) => {
          const m2 = markers[idx + 1];
          const rawPts = getSegmentPoints(m1, m2);
          const displayPts =
            activeRouteStyle === 'smooth' ? buildSmoothPathPoints(rawPts) : rawPts;
          const sampled = samplePolylineAtFraction(displayPts, 0.58, imgRatio);
          if (!sampled || sampled.totalLength < 5) return null;
          return (
            <div
              key={`arrow-${m1.id}-${m2.id}`}
              style={{
                left: `${sampled.x}%`,
                top: `${sampled.y}%`,
                transform: `translate(-50%, -50%) rotate(${sampled.angleDeg}deg)`,
              }}
              className="absolute pointer-events-none w-5 h-5 rounded-full bg-amber-500 text-white border border-white shadow flex items-center justify-center text-[10px] font-black"
              title={`路线方向：${m1.order} → ${m2.order}`}
            >
              ▶
            </div>
          );
        })}

      {/* 线段中点「+」幽灵把手（按下即生成折点并立即拖动） */}
      {editWaypoints &&
        !addMode &&
        markers.length >= 2 &&
        markers.slice(0, -1).map((m1, idx) => {
          const m2 = markers[idx + 1];
          const rawPts = getSegmentPoints(m1, m2);
          return rawPts.slice(0, -1).map((a, subIdx) => {
            const b = rawPts[subIdx + 1];
            const visualLen = Math.hypot((b.x - a.x) * imgRatio, b.y - a.y);
            if (visualLen < 6) return null;
            const midX = (a.x + b.x) / 2;
            const midY = (a.y + b.y) / 2;
            return (
              <button
                key={`mid-${m1.id}-${subIdx}`}
                type="button"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) =>
                  handleMidpointPointerDown(
                    e,
                    m1.id,
                    subIdx,
                    midX,
                    midY,
                    containerRef.current
                  )
                }
                style={{ left: `${midX}%`, top: `${midY}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 z-10 w-4 h-4 rounded-full bg-white/90 text-emerald-700 border border-emerald-500/80 shadow-sm flex items-center justify-center text-[11px] font-black leading-none hover:scale-125 hover:bg-emerald-600 hover:text-white transition-transform cursor-grab active:cursor-grabbing"
                title={`按住拖弯路段 ${m1.order}→${m2.order}，或点击添加折点`}
              >
                +
              </button>
            );
          });
        })}

      {/* 可拖拽折点圆点（支持拖拽、双击删除、右键删除、选中点 × 删除） */}
      {editWaypoints &&
        markers.length >= 2 &&
        markers.slice(0, -1).map((m1) =>
          (m1.waypointsToNext || []).map((wp, wpIdx) => {
            const isSelectedWp =
              selectedWaypoint?.fromMarkerId === m1.id &&
              selectedWaypoint?.waypointId === wp.id;
            return (
              <div
                key={wp.id}
                style={{ left: `${wp.x}%`, top: `${wp.y}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 z-15"
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedId(null);
                    setSelectedWaypoint({ fromMarkerId: m1.id, waypointId: wp.id });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    deleteWaypoint(m1.id, wp.id);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    deleteWaypoint(m1.id, wp.id);
                  }}
                  onPointerDown={(e) =>
                    handleWaypointPointerDown(e, m1.id, wp.id, containerRef.current)
                  }
                  className={`w-4 h-4 rounded-full border-2 border-white shadow-md cursor-grab active:cursor-grabbing transition-transform ${
                    isSelectedWp
                      ? 'bg-amber-500 ring-4 ring-amber-300/70 scale-125'
                      : 'bg-emerald-600 hover:scale-125'
                  }`}
                  title={`折点 #${wpIdx + 1}（拖拽调整弯折；双击或右键删除）`}
                />
                {isSelectedWp && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteWaypoint(m1.id, wp.id);
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="absolute -top-2.5 -right-2.5 w-4 h-4 rounded-full bg-red-600 hover:bg-red-700 text-white border border-white shadow flex items-center justify-center"
                    title="删除此折点"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            );
          })
        )}

      {/* 可拖拽主点位标与悬浮信息标签 */}
      {markers.map((m) => {
        const selected = selectedId === m.id;
        const flipLeft = m.x > 64;
        return (
          <div
            key={m.id}
            style={{ left: `${m.x}%`, top: `${m.y}%` }}
            className="absolute -translate-x-1/2 -translate-y-1/2 z-20"
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedWaypoint(null);
                setSelectedId(m.id);
              }}
              onPointerDown={(e) => handlePinPointerDown(e, m.id, containerRef.current)}
              className={`w-7 h-7 rounded-full font-mono text-xs font-black text-white border-2 border-white shadow-md flex items-center justify-center cursor-grab active:cursor-grabbing transition-transform ${
                selected
                  ? 'bg-amber-600 ring-4 ring-amber-300/70 scale-110'
                  : 'bg-[#183325] hover:scale-105'
              }`}
              title={`拖拽调整「${m.location}」在地图上的位置`}
            >
              {m.order}
            </button>

            {selected && !addMode && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  removeMarker(m.id);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-red-600 hover:bg-red-700 text-white border border-white shadow flex items-center justify-center"
                title={`删除点位 ${m.order}`}
              >
                <X className="w-2.5 h-2.5" />
              </button>
            )}

            {showLabels && (
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedWaypoint(null);
                  setSelectedId(m.id);
                }}
                className={`absolute top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg border shadow-sm text-[10px] leading-tight whitespace-nowrap max-w-[190px] cursor-pointer transition-colors ${
                  flipLeft ? 'right-8' : 'left-8'
                } ${
                  selected
                    ? 'bg-amber-50/95 border-amber-400 text-amber-950'
                    : 'bg-white/92 border-[#183325]/40 text-stone-800 hover:border-[#183325]'
                }`}
              >
                <div className="font-bold truncate">
                  {m.timeRange ? `${m.timeRange} ` : ''}
                  {m.location}
                </div>
                <div className="text-[9.5px] text-stone-600 truncate">{m.activityName}</div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <section
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      className="bg-white rounded-2xl border border-stone-200 p-5 space-y-3.5 outline-none"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MapIcon className="w-4 h-4 text-emerald-700 shrink-0" />
          <div>
            <h4 className="text-sm font-bold text-stone-900">
              园区路线点位与折线走向标注（支持多折点绕行与自由增删）
            </h4>
            <p className="text-[11px] text-stone-500">
              已结合《{mapName}》标出点位与走向；可拖动线段中点「+」或点击线路添加折点绕开水域/建筑，双击或右键折点可删除。
            </p>
          </div>
        </div>

        {renderToolbar(false)}
      </div>

      {renderMapViewport(inlineContainerRef, false)}

      {/* 快捷点位与折线段列表编辑器 */}
      <div className="pt-2 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-stone-700 inline-flex items-center gap-1.5">
            <Navigation className="w-3.5 h-3.5 text-emerald-700" />
            <span>
              路线顺序、折点与点位修改（{markers.length} 个点位 · {totalWaypoints} 个折点）
            </span>
          </span>
          <button
            type="button"
            onClick={() => insertStopAfter(markers.length - 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 hover:bg-stone-50 text-[11px] font-bold text-stone-700"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新增点位</span>
          </button>
        </div>

        <datalist id={datalistId}>
          {zones.map((z, idx) => (
            <option key={`${z.title}-${idx}`} value={z.title} />
          ))}
        </datalist>

        <div className="space-y-1.5">
          {markers.map((m, idx) => {
            const selected = selectedId === m.id;
            const nextMarker = idx < markers.length - 1 ? markers[idx + 1] : null;
            const wpCount = m.waypointsToNext?.length ?? 0;

            return (
              <React.Fragment key={m.id}>
                <div
                  onClick={() => {
                    setSelectedWaypoint(null);
                    setSelectedId(m.id);
                  }}
                  className={`p-2 rounded-xl border text-xs transition-colors ${
                    selected
                      ? 'bg-amber-50/70 border-amber-300'
                      : 'bg-stone-50/70 border-stone-200/80 hover:border-stone-300'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`w-5 h-5 rounded-full font-mono text-[10px] font-black text-white flex items-center justify-center shrink-0 ${
                        selected ? 'bg-amber-600' : 'bg-[#183325]'
                      }`}
                    >
                      {m.order}
                    </span>
                    <input
                      type="text"
                      value={m.timeRange}
                      onChange={(e) => updateMarkerField(m.id, { timeRange: e.target.value })}
                      placeholder="时段(09:00-09:30)"
                      className="w-28 px-2 py-1 rounded-lg border border-stone-200 bg-white font-mono text-[11px]"
                    />
                    <input
                      type="text"
                      value={m.duration}
                      onChange={(e) => updateMarkerField(m.id, { duration: e.target.value })}
                      placeholder="时长"
                      className="w-16 px-2 py-1 rounded-lg border border-stone-200 bg-white text-[11px]"
                    />
                    <input
                      type="text"
                      list={datalistId}
                      value={m.location}
                      onChange={(e) => updateMarkerField(m.id, { location: e.target.value })}
                      placeholder="园区点位"
                      className="w-36 px-2 py-1 rounded-lg border border-stone-200 bg-white font-semibold text-[11px]"
                    />
                    <input
                      type="text"
                      value={m.activityName}
                      onChange={(e) =>
                        updateMarkerField(m.id, { activityName: e.target.value })
                      }
                      placeholder="标注活动名称"
                      className="flex-1 min-w-[140px] px-2 py-1 rounded-lg border border-stone-200 bg-white text-[11px]"
                    />
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          insertStopAfter(idx);
                        }}
                        className="px-1.5 py-1 rounded-md text-[10px] font-semibold text-emerald-700 hover:bg-emerald-50"
                        title="在此点位下方插入一个新点位"
                      >
                        +插点
                      </button>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          moveMarker(idx, -1);
                        }}
                        className="p-1 text-stone-400 hover:text-stone-700 disabled:opacity-30"
                        title="上移（提前该点位顺序）"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === markers.length - 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          moveMarker(idx, 1);
                        }}
                        className="p-1 text-stone-400 hover:text-stone-700 disabled:opacity-30"
                        title="下移（延后该点位顺序）"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeMarker(m.id);
                        }}
                        className="p-1 text-stone-400 hover:text-red-600"
                        title="删除该标注点位"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* 相邻点位之间的路段折线控制条 */}
                {nextMarker && (
                  <div className="mx-3 px-2.5 py-1 rounded-lg bg-emerald-50/50 border border-emerald-200/70 space-y-1 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-stone-600 font-medium">
                        路段 {m.order} → {nextMarker.order} ·{' '}
                        <span className={wpCount > 0 ? 'text-emerald-700 font-bold' : 'text-stone-500'}>
                          {wpCount > 0 ? `已设 ${wpCount} 个折点` : '直线连接'}
                        </span>
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => addOffsetWaypointToSegment(idx)}
                          className="px-2 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800 hover:bg-emerald-100 font-semibold"
                        >
                          + 添折点
                        </button>
                        <button
                          type="button"
                          disabled={wpCount === 0}
                          onClick={() => handleReduceSegmentWaypoint(m.id)}
                          className="px-2 py-0.5 rounded bg-white border border-amber-200 text-amber-800 hover:bg-amber-50 font-semibold disabled:opacity-40"
                          title="减少该路段最后一个折点"
                        >
                          - 减折点
                        </button>
                        <button
                          type="button"
                          disabled={wpCount === 0}
                          onClick={() => handleClearSegment(m.id)}
                          className="px-2 py-0.5 rounded bg-white border border-stone-200 text-stone-600 hover:bg-stone-100 font-semibold disabled:opacity-40"
                        >
                          拉直
                        </button>
                        <button
                          type="button"
                          onClick={() => insertStopAfter(idx)}
                          className="px-2 py-0.5 rounded bg-white border border-stone-200 text-stone-700 hover:bg-stone-100 font-semibold"
                        >
                          + 插入点位
                        </button>
                      </div>
                    </div>

                    {wpCount > 0 && (
                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        {(m.waypointsToNext || []).map((wp, wpIdx) => {
                          const activeWp =
                            selectedWaypoint?.fromMarkerId === m.id &&
                            selectedWaypoint?.waypointId === wp.id;
                          return (
                            <span
                              key={wp.id}
                              onClick={() => {
                                setSelectedId(null);
                                setSelectedWaypoint({ fromMarkerId: m.id, waypointId: wp.id });
                              }}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] cursor-pointer transition-colors ${
                                activeWp
                                  ? 'bg-amber-100 border-amber-400 text-amber-900 font-bold'
                                  : 'bg-white border-emerald-200 text-stone-600 hover:border-emerald-400'
                              }`}
                            >
                              <span>折点 #{wpIdx + 1}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteWaypoint(m.id, wp.id);
                                }}
                                className="text-stone-400 hover:text-red-600"
                                title={`删除折点 #${wpIdx + 1}`}
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* 放大标注弹窗 */}
      {expanded && (
        <div
          tabIndex={-1}
          onKeyDown={handleKeyDown}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs outline-none"
        >
          <div className="w-full max-w-5xl bg-white rounded-2xl border border-stone-200 shadow-2xl p-4 sm:p-5 space-y-3 max-h-[92vh] flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-extrabold text-stone-900">
                大图标注模式 · 《{mapName}》（拖动线段中点「+」即可拉弯，双击/右键折点可删除）
              </div>
              {renderToolbar(true)}
            </div>
            <div className="flex-1 overflow-auto">
              {renderMapViewport(modalContainerRef, true)}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
