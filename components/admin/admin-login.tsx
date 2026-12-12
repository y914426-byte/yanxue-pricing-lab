'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ShieldCheck, Lock, User, ArrowLeft, KeyRound, AlertCircle } from 'lucide-react';
import { QQSignIn } from '@/components/qq-sign-in';

interface AdminLoginProps {
  passwordInitialized: boolean;
  authenticatedNonAdmin?: { displayName: string; email: string } | null;
  onSuccess: () => void;
}

export function AdminLogin({
  passwordInitialized,
  authenticatedNonAdmin,
  onSuccess,
}: AdminLoginProps) {
  const [mode, setMode] = useState<'login' | 'setup'>(passwordInitialized ? 'login' : 'setup');
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('系统主管理员');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (mode === 'setup' && password !== confirmPassword) {
      setError('两次输入的密码不一致');
      return;
    }

    setBusy(true);
    try {
      const endpoint = mode === 'setup' ? '/api/admin/auth/setup' : '/api/admin/auth/login';
      const payload =
        mode === 'setup'
          ? { username: username.trim(), password, displayName: displayName.trim() }
          : { username: username.trim(), password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || '验证失败，请重试');
        return;
      }
      onSuccess();
    } catch {
      setError('网络请求失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f4f5f4] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-stone-200 shadow-xl overflow-hidden">
        <div className="bg-[#183325] text-white px-6 py-6">
          <div className="flex items-center justify-between mb-4">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 text-xs font-semibold text-emerald-100">
              <ShieldCheck className="w-3.5 h-3.5 text-amber-300" />
              Admin Console
            </span>
            <Link
              href="/"
              className="inline-flex items-center gap-1 text-xs text-white/75 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              返回前台
            </Link>
          </div>
          <h1 className="text-xl font-extrabold tracking-tight">江南农耕研学 · 后台管理系统</h1>
          <p className="text-xs text-white/75 mt-1.5 leading-relaxed">
            {mode === 'setup'
              ? '首次进入后台，请设置独立的管理员账号与密码（同时支持 QQ / Google 管理员登录）。'
              : '请使用后台管理员账号密码，或已授权的 QQ 管理员账号登录。'}
          </p>
        </div>

        <div className="p-6 space-y-5">
          {authenticatedNonAdmin && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
              <div>
                当前已登录账号 <strong>{authenticatedNonAdmin.email}</strong> 暂无管理员权限。请切换管理员账号或使用后台密码登录。
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1.5">管理员账号</label>
              <div className="relative">
                <User className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="例如：admin"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-[#183325]"
                />
              </div>
            </div>

            {mode === 'setup' && (
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1.5">管理员称呼</label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="例如：系统主管理员"
                  className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-[#183325]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1.5">
                {mode === 'setup' ? '设置登录密码（至少 6 位）' : '登录密码'}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="请输入密码"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-[#183325]"
                />
              </div>
            </div>

            {mode === 'setup' && (
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1.5">确认登录密码</label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="请再次输入密码"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-[#183325]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-xl bg-[#183325] hover:bg-[#234935] text-white text-sm font-bold transition-colors disabled:opacity-50"
            >
              {busy ? '正在处理…' : mode === 'setup' ? '初始化密码并进入后台' : '登录后台管理系统'}
            </button>
          </form>

          {!passwordInitialized && (
            <div className="text-center">
              <button
                type="button"
                onClick={() => {
                  setMode(mode === 'setup' ? 'login' : 'setup');
                  setError('');
                }}
                className="text-xs text-stone-500 hover:text-stone-800 underline"
              >
                {mode === 'setup' ? '已通过环境变量配置密码？切换直接登录' : '首次使用？去初始化管理员密码'}
              </button>
            </div>
          )}

          <div className="relative py-1">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-stone-200" />
            </div>
            <div className="relative flex justify-center text-[11px]">
              <span className="bg-white px-2.5 text-stone-400">或使用已授权的团队管理员账号</span>
            </div>
          </div>

          <div className="flex justify-center">
            <QQSignIn text="使用 QQ 管理员登录" onSuccess={onSuccess} />
          </div>
        </div>
      </div>
    </div>
  );
}
