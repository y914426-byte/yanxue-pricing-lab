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
} from 'lucide-react';
import type { PlanMapMarker } from '@/lib/official-doc-export';
import { renderAnnotatedMapToDataUrl } from '@/lib/park-map-route';

type ParkMapRouteEditorProps = {
  mapImageDataUrl: string;
  mapName: string;
  planTitle: string;
  zones: { title: string }[];
  markers: PlanMapMarker[];
  onChange: (nextMarkers: PlanMapMarker[]) => void;
  onResetFromSchedule: () => void;
};

function reindexMarkers(list: PlanMapMarker[]): PlanMapMarker[] {
  return list.map((m, idx) => ({
    ...m,
    order: idx + 1,
  }));
}

export function ParkMapRouteEditor({
  mapImageDataUrl,
  mapName,
  planTitle,
  zones,
  markers,
  onChange,
  onResetFromSchedule,
}: ParkMapRouteEditorProps) {
  const datalistId = useId();
  const inlineContainerRef = useRef<HTMLDivElement | null>(null);
  const modalContainerRef = useRef<HTMLDivElement | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(markers[0]?.id ?? null);
  const [showLabels, setShowLabels] = useState(true);
  const [addMode, setAddMode] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [imgRatio, setImgRatio] = useState<number>(1.4);

  const draggingRef = useRef<{
    id: string;
    container: HTMLDivElement;
  } | null>(null);

  const updateMarker = (id: string, patch: Partial<PlanMapMarker>) => {
    onChange(markers.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  };

  const moveMarker = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= markers.length) return;
    const next = [...markers];
    [next[idx], next[target]] = [next[target], next[idx]];
    onChange(reindexMarkers(next));
  };

  const removeMarker = (id: string) => {
    const next = reindexMarkers(markers.filter((m) => m.id !== id));
    onChange(next);
    if (selectedId === id) {
      setSelectedId(next[0]?.id ?? null);
    }
  };

  const addMarkerAt = (x: number, y: number) => {
    const id = `stop-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const nextMarker: PlanMapMarker = {
      id,
      order: markers.length + 1,
      x: Math.max(3, Math.min(97, Math.round(x * 10) / 10)),
      y: Math.max(4, Math.min(96, Math.round(y * 10) / 10)),
      timeRange: '待定',
      duration: '30分钟',
      activityName: `新增活动点位 ${markers.length + 1}`,
      location: zones[0]?.title || '园区点位',
      note: '',
    };
    onChange(reindexMarkers([...markers, nextMarker]));
    setSelectedId(id);
    setAddMode(false);
  };

  const handleMapClick = (
    e: React.MouseEvent<HTMLDivElement>,
    container: HTMLDivElement | null
  ) => {
    if (!addMode || !container) return;
    const rect = container.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    addMarkerAt(x, y);
  };

  const handlePinPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    id: string,
    container: HTMLDivElement | null
  ) => {
    e.stopPropagation();
    setSelectedId(id);
    if (!container) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = { id, container };
  };

  const handlePinPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = draggingRef.current;
    if (!drag) return;
    const rect = drag.container.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(3, Math.min(97, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(4, Math.min(96, ((e.clientY - rect.top) / rect.height) * 100));
    updateMarker(drag.id, {
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
    });
  };

  const handlePinPointerUp = () => {
    draggingRef.current = null;
  };

  const handleDownloadAnnotatedPng = async () => {
    setDownloading(true);
    try {
      const dataUrl = await renderAnnotatedMapToDataUrl(mapImageDataUrl, markers, planTitle);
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

  const renderMapViewport = (containerRef: React.RefObject<HTMLDivElement | null>, isModal = false) => (
    <div
      ref={containerRef}
      onClick={(e) => handleMapClick(e, containerRef.current)}
      className={`relative w-full overflow-hidden rounded-xl border border-stone-200 bg-stone-100 select-none ${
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

      {/* 路线动线矢量层 */}
      {markers.length >= 2 && (
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
        >
          {markers.slice(0, -1).map((m1, idx) => {
            const m2 = markers[idx + 1];
            return (
              <g key={`${m1.id}-${m2.id}`}>
                <line
                  x1={m1.x}
                  y1={m1.y}
                  x2={m2.x}
                  y2={m2.y}
                  stroke="rgba(255,255,255,0.9)"
                  strokeWidth="6"
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                />
                <line
                  x1={m1.x}
                  y1={m1.y}
                  x2={m2.x}
                  y2={m2.y}
                  stroke="#059669"
                  strokeWidth="3"
                  strokeDasharray="6 4"
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                />
              </g>
            );
          })}
        </svg>
      )}

      {/* 方向箭头徽标（放在每段路线的 58% 处，角度按图片真实宽高比计算） */}
      {markers.length >= 2 &&
        markers.slice(0, -1).map((m1, idx) => {
          const m2 = markers[idx + 1];
          const dx = (m2.x - m1.x) * imgRatio;
          const dy = m2.y - m1.y;
          if (Math.hypot(dx, dy) < 5) return null;
          const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
          const midX = m1.x + (m2.x - m1.x) * 0.58;
          const midY = m1.y + (m2.y - m1.y) * 0.58;
          return (
            <div
              key={`arrow-${m1.id}-${m2.id}`}
              style={{
                left: `${midX}%`,
                top: `${midY}%`,
                transform: `translate(-50%, -50%) rotate(${angleDeg}deg)`,
              }}
              className="absolute pointer-events-none w-5 h-5 rounded-full bg-amber-500 text-white border border-white shadow flex items-center justify-center text-[10px] font-black"
              title={`路线方向：${m1.order} → ${m2.order}`}
            >
              ▶
            </div>
          );
        })}

      {/* 可拖拽点位标与悬浮信息标签 */}
      {markers.map((m) => {
        const selected = selectedId === m.id;
        const flipLeft = m.x > 64;
        return (
          <div
            key={m.id}
            style={{ left: `${m.x}%`, top: `${m.y}%` }}
            className="absolute -translate-x-1/2 -translate-y-1/2 z-10"
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedId(m.id);
              }}
              onPointerDown={(e) => handlePinPointerDown(e, m.id, containerRef.current)}
              onPointerMove={handlePinPointerMove}
              onPointerUp={handlePinPointerUp}
              className={`w-7 h-7 rounded-full font-mono text-xs font-black text-white border-2 border-white shadow-md flex items-center justify-center cursor-grab active:cursor-grabbing transition-transform ${
                selected
                  ? 'bg-amber-600 ring-4 ring-amber-300/70 scale-110'
                  : 'bg-[#183325] hover:scale-105'
              }`}
              title={`拖拽调整「${m.location}」在地图上的位置`}
            >
              {m.order}
            </button>

            {showLabels && (
              <div
                onClick={(e) => {
                  e.stopPropagation();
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
    <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MapIcon className="w-4 h-4 text-emerald-700 shrink-0" />
          <div>
            <h4 className="text-sm font-bold text-stone-900">
              园区路线点位与走向标注（可直接拖拽调整）
            </h4>
            <p className="text-[11px] text-stone-500">
              已结合《{mapName}》自动标出点位、时间与箭头走向；拖拽圆点可挪动位置，导出 Word/PDF 时会自动附上标注图。
            </p>
          </div>
        </div>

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
            onClick={() => setShowLabels((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 font-semibold text-stone-700"
          >
            {showLabels ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{showLabels ? '隐藏标签' : '显示标签'}</span>
          </button>

          <button
            type="button"
            onClick={onResetFromSchedule}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 font-semibold text-stone-700"
            title="按时间轴恢复默认自动标注"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>重置默认</span>
          </button>

          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 font-semibold text-stone-700"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>放大标注</span>
          </button>

          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownloadAnnotatedPng()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#183325] hover:bg-[#234935] text-white font-bold disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloading ? '合成中…' : '导出路线图'}</span>
          </button>
        </div>
      </div>

      {renderMapViewport(inlineContainerRef, false)}

      {/* 快捷点位与走向列表编辑器 */}
      <div className="pt-2 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-stone-700 inline-flex items-center gap-1.5">
            <Navigation className="w-3.5 h-3.5 text-emerald-700" />
            <span>路线顺序与标注信息修改（{markers.length} 个点位）</span>
          </span>
          <button
            type="button"
            onClick={() => addMarkerAt(50, 50)}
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
            return (
              <div
                key={m.id}
                onClick={() => setSelectedId(m.id)}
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
                    onChange={(e) => updateMarker(m.id, { timeRange: e.target.value })}
                    placeholder="时段(09:00-09:30)"
                    className="w-28 px-2 py-1 rounded-lg border border-stone-200 bg-white font-mono text-[11px]"
                  />
                  <input
                    type="text"
                    value={m.duration}
                    onChange={(e) => updateMarker(m.id, { duration: e.target.value })}
                    placeholder="时长"
                    className="w-16 px-2 py-1 rounded-lg border border-stone-200 bg-white text-[11px]"
                  />
                  <input
                    type="text"
                    list={datalistId}
                    value={m.location}
                    onChange={(e) => updateMarker(m.id, { location: e.target.value })}
                    placeholder="园区点位"
                    className="w-36 px-2 py-1 rounded-lg border border-stone-200 bg-white font-semibold text-[11px]"
                  />
                  <input
                    type="text"
                    value={m.activityName}
                    onChange={(e) => updateMarker(m.id, { activityName: e.target.value })}
                    placeholder="标注活动名称"
                    className="flex-1 min-w-[140px] px-2 py-1 rounded-lg border border-stone-200 bg-white text-[11px]"
                  />
                  <div className="flex items-center gap-0.5 shrink-0">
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
            );
          })}
        </div>
      </div>

      {/* 放大标注弹窗 */}
      {expanded && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-5xl bg-white rounded-2xl border border-stone-200 shadow-2xl p-4 sm:p-5 space-y-3 max-h-[92vh] flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-extrabold text-stone-900">
                大图标注模式 · 《{mapName}》（拖拽点位圆点调整位置，点击上方按钮可加点）
              </div>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setAddMode((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-bold ${
                    addMode
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-stone-50 text-stone-700 border-stone-200'
                  }`}
                >
                  <MousePointerClick className="w-3.5 h-3.5" />
                  <span>{addMode ? '点击图中放置点位…' : '点击地图加点'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#183325] text-white font-bold"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>完成收起</span>
                </button>
              </div>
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
