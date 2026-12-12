/**
 * 全站动态配置定义与校验（客户端与服务端共用，无服务端运行时依赖）
 */

export type AnnouncementType = 'info' | 'warning' | 'success';

export type SiteConfig = {
  brandName: string;
  brandMark: string;
  workbenchTitle: string;
  workbenchSubtitle: string;
  announcementEnabled: boolean;
  announcementText: string;
  announcementType: AnnouncementType;
  contactPhone: string;
  contactWechat: string;
  defaultLocation: string;
  footerText: string;
  updatedAt?: string;
  updatedBy?: string;
};

export const DEFAULT_SITE_CONFIG: SiteConfig = {
  brandName: '江南农耕研学',
  brandMark: '耕',
  workbenchTitle: '运营工作台',
  workbenchSubtitle: '覆盖方案策划、精准测算、排期日历与物资备货四大关键环节。',
  announcementEnabled: false,
  announcementText: '',
  announcementType: 'info',
  contactPhone: '',
  contactWechat: '',
  defaultLocation: '江南农耕文化园',
  footerText: '© 2026 江南农耕文化研学项目组 · All Rights Reserved',
};

function cleanStr(val: unknown, fallback: string, maxLen: number): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return trimmed.slice(0, maxLen);
}

export function normalizeSiteConfig(input: unknown): SiteConfig {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const typeVal = raw.announcementType;
  const announcementType: AnnouncementType =
    typeVal === 'warning' || typeVal === 'success' || typeVal === 'info' ? typeVal : 'info';

  return {
    brandName: cleanStr(raw.brandName, DEFAULT_SITE_CONFIG.brandName, 40) || DEFAULT_SITE_CONFIG.brandName,
    brandMark: cleanStr(raw.brandMark, DEFAULT_SITE_CONFIG.brandMark, 4) || DEFAULT_SITE_CONFIG.brandMark,
    workbenchTitle:
      cleanStr(raw.workbenchTitle, DEFAULT_SITE_CONFIG.workbenchTitle, 40) || DEFAULT_SITE_CONFIG.workbenchTitle,
    workbenchSubtitle: cleanStr(raw.workbenchSubtitle, DEFAULT_SITE_CONFIG.workbenchSubtitle, 200),
    announcementEnabled: Boolean(raw.announcementEnabled),
    announcementText: cleanStr(raw.announcementText, '', 300),
    announcementType,
    contactPhone: cleanStr(raw.contactPhone, '', 60),
    contactWechat: cleanStr(raw.contactWechat, '', 80),
    defaultLocation:
      cleanStr(raw.defaultLocation, DEFAULT_SITE_CONFIG.defaultLocation, 80) || DEFAULT_SITE_CONFIG.defaultLocation,
    footerText: cleanStr(raw.footerText, DEFAULT_SITE_CONFIG.footerText, 120) || DEFAULT_SITE_CONFIG.footerText,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : undefined,
  };
}
