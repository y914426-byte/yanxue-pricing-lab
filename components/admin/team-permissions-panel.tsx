'use client';

import React, { useEffect, useState } from 'react';
import {
  UserPlus,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
} from 'lucide-react';
import type { AuthorizedUser, UserRole } from '@/lib/calendar-auth';

const DEPARTMENTS = ['研学策划部', '带队导师组', '地接运营部', '财务与定价组', '综合行政部'];

export function TeamPermissionsPanel() {
  const [users, setUsers] = useState<AuthorizedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newDepartment, setNewDepartment] = useState('研学策划部');
  const [newRole, setNewRole] = useState<UserRole>('editor');

  const loadUsers = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/calendar-permissions', { cache: 'no-store' });
      const data = (await res.json()) as { users?: AuthorizedUser[]; error?: string };
      if (!res.ok) throw new Error(data.error || '读取成员列表失败');
      setUsers(data.users || []);
    } catch (e) {
      setFeedback({ type: 'error', text: e instanceof Error ? e.message : '读取失败' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadUsers();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    let email = newEmail.trim().toLowerCase();
    if (/^\d{5,12}$/.test(email)) email = `${email}@qq.com`;
    if (!email.includes('@')) {
      setFeedback({ type: 'error', text: '请输入有效邮箱或纯 QQ 号' });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/calendar-permissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          role: newRole,
          display_name: newName.trim(),
          department: newDepartment,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || '添加失败');
      setNewEmail('');
      setNewName('');
      setFeedback({ type: 'success', text: `已成功授权 ${email}` });
      await loadUsers();
    } catch (e) {
      setFeedback({ type: 'error', text: e instanceof Error ? e.message : '授权失败' });
    } finally {
      setBusy(false);
    }
  };

  const handleRoleChange = async (email: string, role: UserRole) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/calendar-permissions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, role }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || '修改失败');
      setFeedback({ type: 'success', text: `已更新 ${email} 的角色权限` });
      await loadUsers();
    } catch (e) {
      setFeedback({ type: 'error', text: e instanceof Error ? e.message : '修改失败' });
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (email: string) => {
    if (!window.confirm(`确定移除 ${email} 的协作权限吗？`)) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/calendar-permissions?email=${encodeURIComponent(email)}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || '移除失败');
      setFeedback({ type: 'success', text: `已收回 ${email} 的权限` });
      await loadUsers();
    } catch (e) {
      setFeedback({ type: 'error', text: e instanceof Error ? e.message : '移除失败' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-stone-900">团队权限与协作者管理</h2>
          <p className="text-xs text-stone-500 mt-0.5">
            支持输入纯 QQ 号（自动补全 @qq.com）或 Google 邮箱，分配管理员、策划编辑或只读权限，即刻生效。
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadUsers()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700 self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          刷新名单
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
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

      {/* 新增授权表单 */}
      <form onSubmit={handleAdd} className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
          <UserPlus className="w-4 h-4 text-[#183325]" />
          <span>新增团队成员授权</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs">
          <div className="sm:col-span-4">
            <label className="block font-bold text-stone-700 mb-1">QQ 号或邮箱 *</label>
            <input
              type="text"
              required
              placeholder="如 12345678 或 name@gmail.com"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-stone-200"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block font-bold text-stone-700 mb-1">姓名 / 称呼</label>
            <input
              type="text"
              placeholder="如：李导师"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-stone-200"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-bold text-stone-700 mb-1">部门</label>
            <select
              value={newDepartment}
              onChange={(e) => setNewDepartment(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white"
            >
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <label className="block font-bold text-stone-700 mb-1">角色</label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white font-semibold"
            >
              <option value="editor">策划编辑（可编排）</option>
              <option value="admin">系统管理员（全权）</option>
              <option value="viewer">只读成员（仅浏览）</option>
            </select>
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-xl bg-[#183325] hover:bg-[#234935] text-white text-xs font-bold disabled:opacity-50"
          >
            {busy ? '处理中…' : '确认添加授权'}
          </button>
        </div>
      </form>

      {/* 成员列表 */}
      <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-stone-100 flex items-center justify-between text-xs font-bold text-stone-700">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#183325]" />
            已授权成员列表（{users.length}）
          </span>
        </div>

        {loading ? (
          <div className="p-6 space-y-2.5">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-12 rounded-xl bg-stone-100 animate-pulse" />
            ))}
          </div>
        ) : users.length === 0 ? (
          <div className="py-12 text-center text-xs text-stone-400">暂无已授权的外部协作者</div>
        ) : (
          <div className="divide-y divide-stone-100">
            {users.map((u) => (
              <div
                key={u.email}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs hover:bg-stone-50/70"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <strong className="text-stone-900 font-bold">{u.email}</strong>
                    {u.display_name && <span className="text-stone-500">({u.display_name})</span>}
                    <span className="px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 text-[11px]">
                      {u.department || '研学项目组'}
                    </span>
                  </div>
                  <div className="text-[11px] text-stone-400 mt-0.5">
                    添加时间：{u.created_at ? new Date(u.created_at).toLocaleDateString('zh-CN') : '—'}
                  </div>
                </div>
                <div className="flex items-center gap-2 self-end sm:self-auto">
                  <select
                    disabled={busy}
                    value={u.role}
                    onChange={(e) => void handleRoleChange(u.email, e.target.value as UserRole)}
                    className="px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white font-semibold text-xs"
                  >
                    <option value="editor">策划编辑</option>
                    <option value="admin">系统管理员</option>
                    <option value="viewer">只读成员</option>
                  </select>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRemove(u.email)}
                    className="p-1.5 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50"
                    title="移除权限"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
