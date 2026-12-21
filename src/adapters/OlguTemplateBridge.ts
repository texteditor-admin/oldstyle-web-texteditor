import { ResmiYaziEditor } from '../core/Editor';
import {
  LockedTemplateOptions,
  OLGU_TEMPLATE_PRESETS,
  OlguTemplateData,
  buildLockedTemplateFromPreset
} from '../core/TemplateFrame';

export interface OlguBridgeHandle {
  refresh: () => void;
  destroy: () => void;
}

export interface OlguDynamicServerTemplate {
  id?: string;
  name?: string;
  headerHtml?: string;
  bodyHtml?: string;
  footerHtml?: string;
  options?: Partial<LockedTemplateOptions>;
}

const BIRIM_CACHE_TTL_MS = 300_000;
const BIRIM_CACHE = new Map<string, { fetchedAt: number; birim: any | null }>();
const BIRIM_INFLIGHT = new Map<string, Promise<any | null>>();

const EKLER_CACHE_TTL_MS = 30_000;
const EKLER_CACHE = new Map<string, { fetchedAt: number; ekler: any[] }>();
const EKLER_INFLIGHT = new Set<string>();

function installBelgeDetayNetworkListener(): void {
  if (typeof window === 'undefined') return;
  const win = window as any;
  if (win.__OLDSTYLE_BELGE_XHR_HOOKED__) return;
  win.__OLDSTYLE_BELGE_XHR_HOOKED__ = true;

  const extractQueryParam = (url: string, key: string): string => {
    const m = new RegExp(`[?&]${key}=([^&#]*)`, 'i').exec(url);
    return m ? decodeURIComponent(m[1]) : '';
  };

  const handleBelgePayload = (raw: any, reqUrl: string) => {
    try {
      const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const belgeObj = obj && typeof obj === 'object' ? (obj.Data && typeof obj.Data === 'object' ? obj.Data : obj) : null;
      if (
        !belgeObj ||
        typeof belgeObj !== 'object' ||
        !(
          Array.isArray(belgeObj.BelgeOnaylari) ||
          Array.isArray(belgeObj.BelgeIlgileri) ||
          Array.isArray(belgeObj.BelgeEkleri) ||
          typeof belgeObj.IcerikString === 'string' ||
          typeof belgeObj.Konu === 'string'
        )
      ) {
        return;
      }

      const belgeId = String(belgeObj.Id || belgeObj.BelgeId || extractQueryParam(reqUrl, 'belgeId') || '').trim();
      const birimId = String(belgeObj.BirimId || extractQueryParam(reqUrl, 'birimId') || '').trim();
      const eklerRequested = !/eklerOkunsunMu=false/i.test(reqUrl);

      if (eklerRequested && Array.isArray(belgeObj.BelgeEkleri) && belgeId) {
        EKLER_CACHE.set(belgeId, { fetchedAt: Date.now(), ekler: belgeObj.BelgeEkleri });
      }

      // pdfOnIzleDuzenle isteği eklerOkunsunMu=false ile geldiyse mevcut önbellekten ekle veya hafif ekler sorgusu at
      const prevDetay = win.__OLDSTYLE_LAST_BELGE_DETAY__;
      const hasEkler = Array.isArray(belgeObj.BelgeEkleri) && belgeObj.BelgeEkleri.length > 0;
      if (!hasEkler && belgeId) {
        const cached = EKLER_CACHE.get(belgeId);
        if (cached && Date.now() - cached.fetchedAt <= EKLER_CACHE_TTL_MS) {
          belgeObj.BelgeEkleri = cached.ekler;
        } else if (
          prevDetay &&
          String(prevDetay.Id || prevDetay.BelgeId || '') === belgeId &&
          Array.isArray(prevDetay.BelgeEkleri) &&
          prevDetay.BelgeEkleri.length > 0
        ) {
          belgeObj.BelgeEkleri = prevDetay.BelgeEkleri;
        }
      }

      // Hafif ekler-only yanıtı geldiyse mevcut belge detayının üstüne sadece BelgeEkleri'ni birleştir
      const isEklerOnlyFollowup = /__oldstyleEklerOnly=1/i.test(reqUrl);
      if (isEklerOnlyFollowup) {
        if (belgeId && Array.isArray(belgeObj.BelgeEkleri)) {
          EKLER_CACHE.set(belgeId, { fetchedAt: Date.now(), ekler: belgeObj.BelgeEkleri });
          if (prevDetay && String(prevDetay.Id || prevDetay.BelgeId || '') === belgeId) {
            prevDetay.BelgeEkleri = belgeObj.BelgeEkleri;
          } else {
            win.__OLDSTYLE_LAST_BELGE_DETAY__ = belgeObj;
          }
          win.dispatchEvent(new CustomEvent('oldstyle:olgu-belge-detay'));
        }
        return;
      }

      if (belgeId && !belgeObj.Id) {
        belgeObj.Id = Number(belgeId) || belgeId;
      }
      win.__OLDSTYLE_LAST_BELGE_DETAY__ = belgeObj;
      win.dispatchEvent(new CustomEvent('oldstyle:olgu-belge-detay'));

      // eklerOkunsunMu=false ile açılan "İçerik Düzenle" penceresinde Ekler listesini arka planda çek
      if (
        !eklerRequested &&
        belgeId &&
        (!Array.isArray(belgeObj.BelgeEkleri) || belgeObj.BelgeEkleri.length === 0) &&
        !EKLER_INFLIGHT.has(belgeId) &&
        typeof win.jQuery?.ajax === 'function'
      ) {
        const cached = EKLER_CACHE.get(belgeId);
        if (!cached || Date.now() - cached.fetchedAt > EKLER_CACHE_TTL_MS) {
          EKLER_INFLIGHT.add(belgeId);
          const ekUrl =
            `/api/ebys/belgeyiayrintilioku?belgeId=${encodeURIComponent(belgeId)}` +
            `&bilesenlerOkunsunMu=false&iceriklerOkunsunMu=false&eklerOkunsunMu=true` +
            (birimId ? `&birimId=${encodeURIComponent(birimId)}` : '') +
            `&__oldstyleEklerOnly=1`;
          try {
            const req = win.jQuery.ajax({
              url: ekUrl,
              type: 'GET',
              dataType: 'json',
              cache: false
            });
            const cleanup = () => EKLER_INFLIGHT.delete(belgeId);
            if (typeof req?.always === 'function') {
              req.always(cleanup);
            } else if (typeof req?.finally === 'function') {
              req.finally(cleanup);
            } else {
              cleanup();
            }
          } catch {
            EKLER_INFLIGHT.delete(belgeId);
          }
        }
      }
    } catch {}
  };

  try {
    const XHRProto = win.XMLHttpRequest?.prototype;
    if (XHRProto && typeof XHRProto.open === 'function' && typeof XHRProto.send === 'function') {
      const origOpen = XHRProto.open;
      const origSend = XHRProto.send;

      XHRProto.open = function (method: string, url: string | URL, ...rest: any[]) {
        try {
          (this as any).__oldstyleReqUrl = typeof url === 'string' ? url : String(url || '');
        } catch {}
        return origOpen.apply(this, [method, url, ...rest]);
      };

      XHRProto.send = function (...args: any[]) {
        try {
          const reqUrl = String((this as any).__oldstyleReqUrl || '');
          if (/api\/ebys\/belgeyiayrintilioku/i.test(reqUrl)) {
            this.addEventListener('load', function (this: XMLHttpRequest) {
              if (this.status >= 200 && this.status < 300) {
                if (this.responseType === '' || this.responseType === 'text') {
                  handleBelgePayload(this.responseText, reqUrl);
                } else if (this.response) {
                  handleBelgePayload(this.response, reqUrl);
                }
              }
            });
          }
        } catch {}
        return origSend.apply(this, args);
      };
    }
  } catch {}
}

installBelgeDetayNetworkListener();

function getCachedBirim(birimId: string | null): any | null {
  if (!birimId) return null;
  const entry = BIRIM_CACHE.get(birimId);
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > BIRIM_CACHE_TTL_MS) {
    BIRIM_CACHE.delete(birimId);
    return null;
  }
  return entry.birim;
}

function hasFreshBirimCache(birimId: string | null): boolean {
  if (!birimId) return true;
  const entry = BIRIM_CACHE.get(birimId);
  if (!entry) return false;
  if (Date.now() - entry.fetchedAt > BIRIM_CACHE_TTL_MS) {
    BIRIM_CACHE.delete(birimId);
    return false;
  }
  return true;
}

function fetchOlguBirimById(birimId: string): Promise<any | null> {
  if (!birimId) return Promise.resolve(null);
  const existing = BIRIM_CACHE.get(birimId);
  if (existing && Date.now() - existing.fetchedAt <= BIRIM_CACHE_TTL_MS) {
    return Promise.resolve(existing.birim);
  }
  const inflight = BIRIM_INFLIGHT.get(birimId);
  if (inflight) return inflight;

  const win = typeof window !== 'undefined' ? (window as any) : null;
  const ajax = win?.jQuery?.ajax;
  if (typeof ajax !== 'function') {
    return Promise.resolve(null);
  }

  const promise = new Promise<any | null>((resolve) => {
    try {
      const req = ajax.call(win.jQuery, {
        url: `/api/ebys/birim/?id=${encodeURIComponent(birimId)}`,
        type: 'GET',
        dataType: 'json',
        cache: false
      });

      const onSuccess = (res: any) => {
        const birimObj = res && typeof res === 'object' ? (res.Data || res) : null;
        BIRIM_CACHE.set(birimId, { fetchedAt: Date.now(), birim: birimObj || null });
        resolve(birimObj || null);
      };

      const onError = () => {
        BIRIM_CACHE.set(birimId, { fetchedAt: Date.now(), birim: null });
        resolve(null);
      };

      if (typeof req?.done === 'function' && typeof req?.fail === 'function') {
        req.done(onSuccess).fail(onError);
      } else if (typeof req?.then === 'function') {
        req.then(onSuccess, onError);
      } else {
        resolve(null);
      }
    } catch {
      resolve(null);
    }
  }).finally(() => {
    BIRIM_INFLIGHT.delete(birimId);
  });

  BIRIM_INFLIGHT.set(birimId, promise);
  return promise;
}

const SERVER_TEMPLATE_TTL_MS = 60_000;
const SERVER_TEMPLATE_CACHE = new Map<string, { fetchedAt: number; tpl: OlguDynamicServerTemplate | null }>();
const SERVER_TEMPLATE_INFLIGHT = new Map<string, Promise<OlguDynamicServerTemplate | null>>();
let serverTemplateAuthBlocked = false;

function getCachedServerTemplate(templateId: string | null): OlguDynamicServerTemplate | null {
  if (!templateId) return null;
  const entry = SERVER_TEMPLATE_CACHE.get(templateId);
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > SERVER_TEMPLATE_TTL_MS) {
    SERVER_TEMPLATE_CACHE.delete(templateId);
    return null;
  }
  return entry.tpl;
}

function hasFreshCacheEntry(templateId: string | null): boolean {
  if (!templateId) return true;
  const entry = SERVER_TEMPLATE_CACHE.get(templateId);
  if (!entry) return false;
  if (Date.now() - entry.fetchedAt > SERVER_TEMPLATE_TTL_MS) {
    SERVER_TEMPLATE_CACHE.delete(templateId);
    return false;
  }
  return true;
}

function fetchOlguServerTemplate(templateId: string): Promise<OlguDynamicServerTemplate | null> {
  if (!templateId || serverTemplateAuthBlocked) {
    return Promise.resolve(null);
  }

  const cachedEntry = SERVER_TEMPLATE_CACHE.get(templateId);
  if (cachedEntry && Date.now() - cachedEntry.fetchedAt <= SERVER_TEMPLATE_TTL_MS) {
    return Promise.resolve(cachedEntry.tpl);
  }

  const inflight = SERVER_TEMPLATE_INFLIGHT.get(templateId);
  if (inflight) {
    return inflight;
  }

  const win = typeof window !== 'undefined' ? (window as any) : null;
  const ajax = win?.jQuery?.ajax;
  if (typeof ajax !== 'function') {
    return Promise.resolve(null);
  }

  const promise = new Promise<OlguDynamicServerTemplate | null>((resolve) => {
    try {
      const req = ajax.call(win.jQuery, {
        url: `/api/admin/html-template-detailed/${encodeURIComponent(templateId)}`,
        type: 'GET',
        dataType: 'json',
        cache: false
      });

      const onSuccess = (res: any) => {
        const bodyHtml = typeof res?.Content?.Body === 'string' ? res.Content.Body : '';
        if (!bodyHtml.trim()) {
          SERVER_TEMPLATE_CACHE.set(templateId, { fetchedAt: Date.now(), tpl: null });
          resolve(null);
          return;
        }

        const srvOpts = res?.Content?.Options || {};
        const options: Partial<LockedTemplateOptions> = {};
        if (typeof res?.Content?.Css === 'string' && res.Content.Css.trim()) {
          options.bodyCss = res.Content.Css;
        }
        if (typeof srvOpts.DisplayHeaderOnFirstPage === 'boolean') {
          options.displayHeaderOnFirstPage = srvOpts.DisplayHeaderOnFirstPage;
        }
        if (typeof srvOpts.FooterOnlyOnLastPage === 'boolean') {
          options.footerOnlyOnLastPage = srvOpts.FooterOnlyOnLastPage;
        }
        if (typeof srvOpts.PageNumberTemplate === 'string' && srvOpts.PageNumberTemplate.trim()) {
          options.pageNumberTemplate = srvOpts.PageNumberTemplate;
        }

        const tpl: OlguDynamicServerTemplate = {
          id: String(res?.Id || templateId),
          name: String(res?.Description || '').trim() || undefined,
          headerHtml: typeof res?.Content?.Header === 'string' ? res.Content.Header : undefined,
          bodyHtml,
          footerHtml: typeof res?.Content?.Footer === 'string' ? res.Content.Footer : undefined,
          options
        };

        SERVER_TEMPLATE_CACHE.set(templateId, { fetchedAt: Date.now(), tpl });
        resolve(tpl);
      };

      const onError = (xhr: any) => {
        const status = xhr?.status;
        if (status === 401 || status === 403) {
          serverTemplateAuthBlocked = true;
        }
        SERVER_TEMPLATE_CACHE.set(templateId, { fetchedAt: Date.now(), tpl: null });
        resolve(null);
      };

      if (typeof req?.done === 'function' && typeof req?.fail === 'function') {
        req.done(onSuccess).fail(onError);
      } else if (typeof req?.then === 'function') {
        req.then(onSuccess, onError);
      } else {
        resolve(null);
      }
    } catch {
      resolve(null);
    }
  }).finally(() => {
    SERVER_TEMPLATE_INFLIGHT.delete(templateId);
  });

  SERVER_TEMPLATE_INFLIGHT.set(templateId, promise);
  return promise;
}

function toSafeText(value: any): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    return formatOlguDate(value);
  }
  return String(value).trim();
}

function formatOlguDate(value: any): string {
  if (value === null || value === undefined || value === '') return '';
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return '';
    const dd = String(value.getDate()).padStart(2, '0');
    const mm = String(value.getMonth() + 1).padStart(2, '0');
    const yyyy = value.getFullYear();
    return `${dd}.${mm}.${yyyy}`;
  }
  const str = String(value).trim();
  if (!str) return '';
  // ISO tarih biçimi (örn. 2026-12-18T00:00:00) geldiyse dd.MM.yyyy formatına çevir
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(str);
  if (isoMatch) {
    return `${isoMatch[3]}.${isoMatch[2]}.${isoMatch[1]}`;
  }
  return str;
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeWithBreaks(str: string): string {
  return escapeHtml(str).replace(/\r?\n/g, '<br />');
}

function parsePersonWithTitle(rawText: string): string {
  const cleaned = String(rawText || '').trim();
  if (!cleaned) return '';
  const match = /^(.+?)\s*\(([^)]+)\)\s*$/.exec(cleaned);
  if (match) {
    const name = escapeHtml(match[1].trim());
    const title = escapeHtml(match[2].trim());
    return `${name}<br />${title}`;
  }
  return escapeHtml(cleaned);
}

function readKendoValue(selector: string, root: ParentNode): string {
  const el = root.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(selector);
  if (!el) return '';
  const win = typeof window !== 'undefined' ? (window as any) : null;
  if (win?.jQuery) {
    try {
      const jq = win.jQuery(el);
      const widget = jq.data('kendoDropDownList') || jq.data('kendoComboBox');
      if (widget && typeof widget.text === 'function') {
        const txt = String(widget.text() || '').trim();
        if (txt && !txt.startsWith('Seçiniz')) return txt;
      }
    } catch {}
  }
  if (el instanceof HTMLSelectElement && el.selectedIndex >= 0) {
    const txt = (el.options[el.selectedIndex]?.text || '').trim();
    if (txt && !txt.startsWith('Seçiniz')) return txt;
  }
  return (el.value || '').trim();
}

function readKendoRawValue(selector: string, root: ParentNode): string {
  const el = root.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(selector);
  if (!el) return '';
  const win = typeof window !== 'undefined' ? (window as any) : null;
  if (win?.jQuery) {
    try {
      const jq = win.jQuery(el);
      const widget = jq.data('kendoDropDownList') || jq.data('kendoComboBox');
      if (widget && typeof widget.value === 'function') {
        const val = String(widget.value() ?? '').trim();
        if (val) return val;
      }
    } catch {}
  }
  return (el.value || '').trim();
}

function tryGetBelgeDuzenleModel(): { belge?: any; birim?: any; dtsIlgiler?: any; dtsEkler?: any; dtsDagitimlar?: any; dsBelgeOnaylari?: any } | null {
  try {
    const win = window as any;
    if (typeof win.require === 'function' && win.require.defined && win.require.defined('modules/ebys/belge-duzenle')) {
      const view = win.require('modules/ebys/belge-duzenle');
      const m = view?.model || view?.viewModel;
      if (m) {
        return {
          belge: m.get ? m.get('belge') : m.belge,
          birim: m.get ? m.get('EbysBirimi') : m.EbysBirimi,
          dtsIlgiler: m.dtsIlgiler,
          dtsEkler: m.dtsEkler,
          dtsDagitimlar: m.dtsDagitimlar,
          dsBelgeOnaylari: m.dsBelgeOnaylari
        };
      }
    }
  } catch {}
  return null;
}

function tryGetBelgeIslemleriBirim(): { birim?: any; birimId?: string } | null {
  try {
    const win = window as any;
    if (typeof win.require === 'function' && win.require.defined && win.require.defined('modules/ebys/belgeislemleri')) {
      const view = win.require('modules/ebys/belgeislemleri');
      const m = view?.model || view?.viewModel;
      if (m) {
        const rawBirimId = m.get ? m.get('BirimId') : m.BirimId;
        const birimId = rawBirimId !== undefined && rawBirimId !== null && Number(rawBirimId) > 0 ? String(rawBirimId) : undefined;
        let birim = m.get ? m.get('EbysBirimi') : m.EbysBirimi;
        if (!birim && birimId && typeof m.dsBirimler?.get === 'function') {
          birim = m.dsBirimler.get(Number(birimId)) || m.dsBirimler.get(birimId);
        }
        return { birim, birimId };
      }
    }
  } catch {}
  return null;
}

export function extractOlguDocumentData(
  targetEl: HTMLElement,
  instanceName?: string
): {
  data: OlguTemplateData;
  suggestedPreset: string;
  templateId: string | null;
  birimId: string | null;
  needsBirimFetch: boolean;
} {
  const doc = targetEl.ownerDocument || document;
  const scopeRoot: ParentNode =
    targetEl.closest('.modal.bootstrap-dialog') ||
    doc;

  const isBelgeDuzenleDomOpen = Boolean(doc.querySelector('#belgeDuzenle-belgeonaylari-table'));
  const modelCtx = isBelgeDuzenleDomOpen || instanceName !== 'editor1ebyspdf'
    ? tryGetBelgeDuzenleModel()
    : null;
  const fallbackModelCtx = modelCtx || tryGetBelgeDuzenleModel();
  const networkBelge = typeof window !== 'undefined' ? (window as any).__OLDSTYLE_LAST_BELGE_DETAY__ : null;
  const islemlerCtx = tryGetBelgeIslemleriBirim();
  const belge = modelCtx?.belge || networkBelge || fallbackModelCtx?.belge;

  const dropdownBirimId = readKendoRawValue('#birimlerDropDown', doc);
  const rawBirimIdCandidate =
    modelCtx?.birim?.Id ??
    belge?.BirimId ??
    belge?.EbysBirimi?.Id ??
    islemlerCtx?.birim?.Id ??
    islemlerCtx?.birimId ??
    (dropdownBirimId && /^\d+$/.test(dropdownBirimId) ? dropdownBirimId : null);

  const birimId: string | null =
    rawBirimIdCandidate !== null &&
    rawBirimIdCandidate !== undefined &&
    Number(rawBirimIdCandidate) > 0
      ? String(rawBirimIdCandidate)
      : null;

  const cachedBirim = getCachedBirim(birimId);
  const birim = modelCtx?.birim || belge?.EbysBirimi || cachedBirim || islemlerCtx?.birim || null;

  // Logo URL
  const logoImg = doc.querySelector<HTMLImageElement>('.page-logo img.logo-default');
  const logoUrl = logoImg?.getAttribute('src') || logoImg?.src || 'img/logo-wide.png';

  // Belge Türü
  const belgeTuruEl =
    scopeRoot.querySelector('[data-bind*="belge.BelgeTuru.Tanim"]') ||
    doc.querySelector('[data-bind*="belge.BelgeTuru.Tanim"]');
  const belgeTuru = toSafeText(
    belge?.BelgeTuru?.Tanim ||
    belge?.BelgeTuruTanimi ||
    belge?.BirimBelgeTuru?.Tanim ||
    belgeTuruEl?.textContent ||
    ''
  );

  // Sayı / Tarih / Konu
  const sayiInput =
    scopeRoot.querySelector<HTMLInputElement>('input[data-bind*="belge.BelgeNo"]') ||
    doc.querySelector<HTMLInputElement>('input[data-bind*="belge.BelgeNo"]');
  const tarihInput =
    scopeRoot.querySelector<HTMLInputElement>('input[data-bind*="belge.BelgeTarihi"]') ||
    doc.querySelector<HTMLInputElement>('input[data-bind*="belge.BelgeTarihi"]');
  const konuInput =
    scopeRoot.querySelector<HTMLTextAreaElement>('textarea[data-bind*="belge.Konu"]') ||
    doc.querySelector<HTMLTextAreaElement>('textarea[data-bind*="belge.Konu"]');

  const sayiRaw = toSafeText(belge?.BelgeNo || sayiInput?.value || birim?.SayiOneki || '');
  const tarihRaw = formatOlguDate(belge?.BelgeTarihiString || belge?.BelgeTarihi || tarihInput?.value || '');
  const konuRaw = toSafeText(belge?.Konu || konuInput?.value || '');

  // Öncelik & Gizlilik
  const oncelikRaw = readKendoValue('[data-bind*="belge.OncelikDerecesiKodu"]', scopeRoot) ||
    readKendoValue('[data-bind*="belge.OncelikDerecesiKodu"]', doc);
  const gizlilikRaw = readKendoValue('[data-bind*="belge.GizlilikDerecesiKodu"]', scopeRoot) ||
    readKendoValue('[data-bind*="belge.GizlilikDerecesiKodu"]', doc);

  const oncelik = /normal/i.test(oncelikRaw) ? '' : oncelikRaw.toUpperCase();
  const gizlilik = /tasnif|normal|yok/i.test(gizlilikRaw) ? '' : gizlilikRaw.toUpperCase();

  // Birim bilgileri
  const dropdownUnitName = readKendoValue('#birimlerDropDown', doc);
  const liveUnitName = toSafeText(
    birim?.BaslikTanimi ||
    birim?.Tanim ||
    belge?.BirimTanimi ||
    dropdownUnitName ||
    ''
  );
  const hasRealUnit = Boolean(liveUnitName);
  const kurumAdi = toSafeText(birim?.UstBirimTanimi) || 'KEMALPAŞA BELEDİYESİ';
  const yaziBasligi = liveUnitName || 'Gönderen Müdürlük';

  // İlgiler (#belgeDuzenle-ilgiler-table)
  const ilgiLines: string[] = [];
  const rawDsIlgiler = modelCtx?.dtsIlgiler?.data ? modelCtx.dtsIlgiler.data() : null;
  const dsIlgiler =
    (rawDsIlgiler && rawDsIlgiler.length > 0 ? rawDsIlgiler : null) ||
    (Array.isArray(belge?.BelgeIlgileri) ? belge.BelgeIlgileri.filter((r: any) => !r?.SilinmisMi) : null);
  if (dsIlgiler && dsIlgiler.length > 0) {
    for (let i = 0; i < dsIlgiler.length; i++) {
      const row = dsIlgiler[i];
      const harf = row?.Etiket || String.fromCharCode(97 + i);
      const tanim = toSafeText(row?.Tanim);
      if (tanim) ilgiLines.push(`${escapeHtml(String(harf))}) ${escapeHtml(tanim)}`);
    }
  } else {
    const rows = doc.querySelectorAll('#belgeDuzenle-ilgiler-table tbody tr');
    rows.forEach((tr, idx) => {
      const cells = tr.querySelectorAll('td');
      if (cells.length >= 2) {
        const sira = toSafeText(cells[0].textContent || String.fromCharCode(97 + idx));
        const tanim = toSafeText(cells[1].textContent);
        if (tanim) ilgiLines.push(`${escapeHtml(sira)}) ${escapeHtml(tanim)}`);
      }
    });
  }

  // Ekler (#belgeDuzenle-ekler-table)
  const ekLines: string[] = [];
  const rawDsEkler = modelCtx?.dtsEkler?.data ? modelCtx.dtsEkler.data() : null;
  const dsEkler =
    (rawDsEkler && rawDsEkler.length > 0 ? rawDsEkler : null) ||
    (Array.isArray(belge?.BelgeEkleri) ? belge.BelgeEkleri.filter((r: any) => !r?.SilinmisMi) : null);
  if (dsEkler && dsEkler.length > 0) {
    for (let i = 0; i < dsEkler.length; i++) {
      const row = dsEkler[i];
      const sira = row?.SiraNo || i + 1;
      const tanim = toSafeText(row?.Tanim || row?.Aciklama);
      if (tanim) ekLines.push(`${escapeHtml(String(sira))}- ${escapeHtml(tanim)}`);
    }
  } else {
    const rows = doc.querySelectorAll('#belgeDuzenle-ekler-table tbody tr');
    rows.forEach((tr, idx) => {
      const cells = tr.querySelectorAll('td');
      if (cells.length >= 2) {
        const sira = toSafeText(cells[0].textContent || String(idx + 1));
        const tanim = toSafeText(cells[1].textContent);
        if (tanim) ekLines.push(`${escapeHtml(sira)}- ${escapeHtml(tanim)}`);
      }
    });
  }
  const eklerMetni = ekLines.length > 0 ? `Ek :<br />${ekLines.join('<br />')}` : '';

  // Dağıtım & Muhatap (#belgeDuzenle-dagitimlar-table)
  interface DagitimRow {
    alici: string;
    neden: string;
  }
  const dagitimList: DagitimRow[] = [];
  const rawDsDagitim = modelCtx?.dtsDagitimlar?.data ? modelCtx.dtsDagitimlar.data() : null;
  const dsDagitim =
    (rawDsDagitim && rawDsDagitim.length > 0 ? rawDsDagitim : null) ||
    (Array.isArray(belge?.BelgeDagitimlari) ? belge.BelgeDagitimlari.filter((r: any) => !r?.SilinmisMi) : null);
  if (dsDagitim && dsDagitim.length > 0) {
    for (let i = 0; i < dsDagitim.length; i++) {
      const row = dsDagitim[i];
      const alici = String(
        row.Alici || row.DagitimYeriTanimi || row.BirimTanimi || row.KurumTanimi || row.Tanim || ''
      ).trim();
      const neden = String(row.GondermeNedeniTanimi || (row.GondermeNedeniKodu === 'B' ? 'Bilgi' : 'Gereği')).trim();
      if (alici) dagitimList.push({ alici, neden });
    }
  } else {
    const rows = doc.querySelectorAll('#belgeDuzenle-dagitimlar-table tbody tr');
    rows.forEach((tr) => {
      const cells = tr.querySelectorAll('td');
      if (cells.length >= 2) {
        const alici = (cells[0].textContent || '').trim();
        const neden = (cells[1].textContent || 'Gereği').trim();
        if (alici) dagitimList.push({ alici, neden });
      }
    });
  }

  let muhatap = 'BAŞKANLIK MAKAMINA';
  let dagitimVarMi = false;
  let dagitimGeregi = '';
  let dagitimBilgi = '';

  if (dagitimList.length === 1) {
    muhatap = escapeHtml(dagitimList[0].alici);
  } else if (dagitimList.length > 1) {
    muhatap = 'DAĞITIM YERLERİNE';
    dagitimVarMi = true;
    const geregi = dagitimList.filter(d => !/bilgi/i.test(d.neden)).map(d => escapeHtml(d.alici));
    const bilgi = dagitimList.filter(d => /bilgi/i.test(d.neden)).map(d => escapeHtml(d.alici));
    if (geregi.length > 0) {
      dagitimGeregi = `<strong>Gereği:</strong><br />${geregi.join('<br />')}`;
    }
    if (bilgi.length > 0) {
      dagitimBilgi = `<strong>Bilgi:</strong><br />${bilgi.join('<br />')}`;
    }
  } else if (/müdür/i.test(belgeTuru)) {
    muhatap = 'MÜDÜRLÜK MAKAMINA';
  }

  // İmza / Olur / Arz / Paraf (#belgeDuzenle-belgeonaylari-table)
  const imzalar: string[] = [];
  const arzlar: string[] = [];
  const olurlar: string[] = [];
  const paraflar: string[] = [];

  const rawDsOnay = modelCtx?.dsBelgeOnaylari?.data ? modelCtx.dsBelgeOnaylari.data() : null;
  const dsOnay =
    (rawDsOnay && rawDsOnay.length > 0 ? rawDsOnay : null) ||
    (Array.isArray(belge?.BelgeOnaylari) ? belge.BelgeOnaylari : null);
  if (dsOnay && dsOnay.length > 0) {
    for (let i = 0; i < dsOnay.length; i++) {
      const row = dsOnay[i];
      const tur = String(row.TurTanimi || '').trim();
      const turKodu = String(row.TurKodu || '').trim().toUpperCase();
      const kisi = String(row.KullaniciTanimi || '').trim();
      const unvan = String(row.Unvan || row.KullaniciUnvani || '').trim();
      const formatted = unvan
        ? `${escapeHtml(kisi)}<br />${escapeHtml(unvan)}`
        : parsePersonWithTitle(kisi);

      if (/olur/i.test(tur) || turKodu === 'O') {
        olurlar.push(formatted);
      } else if (/arz/i.test(tur) || turKodu === 'A') {
        arzlar.push(formatted);
      } else if (/paraf/i.test(tur) || turKodu === 'P') {
        paraflar.push(formatted.replace(/<br \/>/g, ' - '));
      } else if (formatted) {
        imzalar.push(formatted);
      }
    }
  } else {
    const rows = doc.querySelectorAll('#belgeDuzenle-belgeonaylari-table tbody tr');
    rows.forEach((tr) => {
      const cells = tr.querySelectorAll('td');
      if (cells.length >= 2) {
        const tur = (cells[0].textContent || '').trim();
        const rawPerson = (cells[1].textContent || '').trim();
        const formatted = parsePersonWithTitle(rawPerson);
        if (!formatted) return;

        if (/olur/i.test(tur)) {
          olurlar.push(formatted);
        } else if (/arz/i.test(tur)) {
          arzlar.push(formatted);
        } else if (/paraf/i.test(tur)) {
          paraflar.push(formatted.replace(/<br \/>/g, ' - '));
        } else {
          imzalar.push(formatted);
        }
      }
    });
  }

  // Olgu'da İmzaMetinleri[0] sağda, [1] ortada/solda, [2] solda yer alır
  const imzaMetinleri = imzalar.length > 1 ? [...imzalar].reverse() : imzalar;

  // Bilgi Alınacak Kişi
  const bilgiAlinacakText =
    readKendoValue('[data-bind*="belge.BilgiAlinacakKullaniciId"]', scopeRoot) ||
    readKendoValue('[data-bind*="belge.BilgiAlinacakKullaniciId"]', doc) ||
    String(belge?.BilgiAlinacakKullaniciTanimi || belge?.BilgiAlinacakKisi || '').trim() ||
    (doc.querySelector('.username')?.textContent || '').trim();
  const parsedBilgi = parsePersonWithTitle(bilgiAlinacakText).split('<br />');
  const bilgiKisi = parsedBilgi[0] || escapeHtml(bilgiAlinacakText);
  let bilgiUnvan = parsedBilgi[1] || '';
  if (!bilgiUnvan && dsOnay && dsOnay.length > 0 && bilgiKisi) {
    const targetLower = bilgiAlinacakText.replace(/\s*\([^)]*\)\s*$/, '').trim().toLocaleLowerCase('tr-TR');
    for (let i = 0; i < dsOnay.length; i++) {
      const row = dsOnay[i];
      const kisi = String(row.KullaniciTanimi || '').trim().toLocaleLowerCase('tr-TR');
      const unvan = String(row.Unvan || row.KullaniciUnvani || '').trim();
      if (kisi && targetLower && kisi === targetLower && unvan) {
        bilgiUnvan = escapeHtml(unvan);
        break;
      }
    }
  }
  if (!bilgiUnvan) {
    bilgiUnvan = hasRealUnit ? `${escapeHtml(yaziBasligi)} Personeli` : 'Müdürlük Personeli';
  }

  // Ek İçerik kontrolü (editor1 düzenlenirken editor2 varsa ekle)
  const win = typeof window !== 'undefined' ? (window as any) : null;
  const ekInstanceName = instanceName === 'editor1ebyspdf' ? 'editor2ebyspdf' : 'editor2';
  const ekIcerikHtml =
    win?.CKEDITOR?.instances?.[ekInstanceName]?.getData?.() ||
    win?.CKEDITOR?.instances?.editor2?.getData?.() ||
    win?.CKEDITOR?.instances?.editor2ebyspdf?.getData?.() ||
    belge?.EkIcerikString ||
    '';

  // Şablon türü otomatik tespiti
  let suggestedPreset = 'GIDEN';
  const turLower = belgeTuru.toLocaleLowerCase('tr-TR');
  if (turLower.includes('müdür') && turLower.includes('olur')) {
    suggestedPreset = 'MUDURLUK_OLUR';
  } else if (turLower.includes('olur')) {
    suggestedPreset = 'OLUR';
  } else if (turLower.includes('ilgili makam')) {
    suggestedPreset = 'ILGILI_MAKAMA';
  } else if (olurlar.length > 0 && !turLower.includes('giden') && !turLower.includes('yazı')) {
    suggestedPreset = 'OLUR';
  }

  let data: OlguTemplateData = {
    Logo: {
      LOGO1: logoUrl,
      LOGO4: ''
    },
    Kurum: {
      KurumAdi: escapeHtml(kurumAdi)
    },
    Belge: {
      YaziBasligi: escapeHtml(yaziBasligi),
      EbysKurumAdi: escapeHtml(kurumAdi),
      GizlilikDerecesi: escapeHtml(gizlilik),
      OncelikDerecesi: escapeHtml(oncelik),
      Sayi: escapeHtml(sayiRaw || 'Taslak'),
      Tarih: escapeHtml(tarihRaw),
      KonuMetni: escapeWithBreaks(konuRaw || 'Konu bilgisi belge formundan otomatik alınır.'),
      KonuGittigiYerArasiBoslukSatirlari: '',
      Muhatap: muhatap,
      IlgiMetni: ilgiLines.join('<br />'),
      GittigiYerIcerikArasiBoslukSatirlari: '',
      IcerikImzaArasiBoslukSatirlari: '',
      ImzaMetinleri: imzaMetinleri,
      EkIcerik: ekIcerikHtml,
      BoslukluEkIcerik: ekIcerikHtml,
      EklerMetni: eklerMetni,
      DagitimMetniVarMi: dagitimVarMi,
      DagitimMetniGeregi: dagitimGeregi,
      DagitimMetniBilgi: dagitimBilgi,
      ArzMetinleri: arzlar,
      OlurMetni: olurlar[0] || '',
      ParafMetinleri: paraflar.join('<br />'),
      ElektronikImzaliMi: true,
      EletronikImzaliMi: true,
      KarekodYazdirilacakMi: false,
      KurumKepHesabi: escapeHtml(birim?.KepHesabi || 'kemalpasabel@hs01.kep.tr'),
      BilgiAlinacakKisi: bilgiKisi,
      BilgiAlinacakKisiUnvani: bilgiUnvan,
      BilgiAlinacakKisiTelefonu: ''
    },
    Birim: {
      Adres1: escapeHtml(birim?.Adres1 || 'Mehmet Akif Ersoy Mahallesi İnönü Caddesi No:111'),
      Adres2: escapeHtml(birim?.Adres2 || 'Kemalpaşa/İzmir'),
      TelefonNo1: escapeHtml(birim?.TelefonNo1 || '444 8877'),
      FaksNo: escapeHtml(birim?.FaksNo || '0232 8781031'),
      EPosta: escapeHtml(birim?.EPosta || 'mudurluk@izmir-kemalpasa.bel.tr'),
      InternetAdresi: escapeHtml(birim?.InternetAdresi || 'www.izmir-kemalpasa.bel.tr')
    }
  };

  const rawTemplateId = belge?.BirimBelgeTuru?.TemplateId;
  let templateId: string | null =
    typeof rawTemplateId === 'number' && rawTemplateId > 0
      ? String(rawTemplateId)
      : (typeof rawTemplateId === 'string' && /^\d+$/.test(rawTemplateId.trim()) && Number(rawTemplateId.trim()) > 0
          ? rawTemplateId.trim()
          : OLGU_TEMPLATE_PRESETS[suggestedPreset]?.id || null);

  const hasLiveFormMetadata = Boolean(
    konuRaw ||
    ilgiLines.length > 0 ||
    ekLines.length > 0 ||
    imzaMetinleri.length > 0 ||
    olurlar.length > 0
  );

  const needsBirimFetch = Boolean(
    birimId &&
    !(birim?.EPosta && (birim?.BaslikTanimi || birim?.Tanim))
  );

  if (win) {
    if (hasLiveFormMetadata) {
      win.__OLDSTYLE_LAST_OLGU_DOC__ = { data, suggestedPreset, templateId, birimId };
    } else if (win.__OLDSTYLE_LAST_OLGU_DOC__?.data && (!birimId || !win.__OLDSTYLE_LAST_OLGU_DOC__?.birimId || birimId === win.__OLDSTYLE_LAST_OLGU_DOC__?.birimId)) {
      // İmza öncesi pdf-editor modalında Belge Düzenle DOM'da değilse son bilinen belge bilgilerini kullan
      const cached = win.__OLDSTYLE_LAST_OLGU_DOC__;
      const cb = cached.data.Belge || {};
      const curB = data.Belge || {};
      data = {
        ...cached.data,
        ...data,
        Logo: { ...(cached.data.Logo || {}), ...(data.Logo || {}) },
        Kurum: { ...(cached.data.Kurum || {}), ...(data.Kurum || {}) },
        Birim: { ...(cached.data.Birim || {}), ...(data.Birim || {}) },
        Belge: {
          ...cb,
          ...curB,
          Sayi: sayiRaw ? curB.Sayi : (cb.Sayi || curB.Sayi),
          Tarih: tarihRaw ? curB.Tarih : (cb.Tarih || curB.Tarih),
          KonuMetni: konuRaw ? curB.KonuMetni : (cb.KonuMetni || curB.KonuMetni),
          Muhatap: dagitimList.length > 0 ? curB.Muhatap : (cb.Muhatap || curB.Muhatap),
          IlgiMetni: ilgiLines.length > 0 ? curB.IlgiMetni : (cb.IlgiMetni || ''),
          EklerMetni: ekLines.length > 0 ? curB.EklerMetni : (cb.EklerMetni || ''),
          ImzaMetinleri: imzaMetinleri.length > 0 ? curB.ImzaMetinleri : (cb.ImzaMetinleri || []),
          OlurMetni: olurlar[0] ? curB.OlurMetni : (cb.OlurMetni || ''),
          ArzMetinleri: arzlar.length > 0 ? curB.ArzMetinleri : (cb.ArzMetinleri || []),
          DagitimMetniVarMi: dagitimList.length > 0 ? curB.DagitimMetniVarMi : cb.DagitimMetniVarMi,
          DagitimMetniGeregi: dagitimList.length > 0 ? curB.DagitimMetniGeregi : (cb.DagitimMetniGeregi || ''),
          DagitimMetniBilgi: dagitimList.length > 0 ? curB.DagitimMetniBilgi : (cb.DagitimMetniBilgi || ''),
          EkIcerik: curB.EkIcerik || cb.EkIcerik,
          BoslukluEkIcerik: curB.BoslukluEkIcerik || cb.BoslukluEkIcerik
        }
      };
      if (!belgeTuru && cached.suggestedPreset) {
        suggestedPreset = cached.suggestedPreset;
      }
      if (!(typeof rawTemplateId === 'number' && rawTemplateId > 0) && cached.templateId) {
        templateId = cached.templateId;
      }
    }

    // pdf-editor (İmza Öncesi İçerik Düzenle) tek başına açıldıysa ve hiç imza yoksa alt blok yüksekliğini koru
    if (
      instanceName === 'editor1ebyspdf' &&
      (!data.Belge?.ImzaMetinleri || data.Belge.ImzaMetinleri.length === 0)
    ) {
      data.Belge = {
        ...data.Belge,
        ImzaMetinleri: ['İmza Yetkilisi<br />Birim Yöneticisi'],
        OlurMetni: data.Belge?.OlurMetni || 'Onay Makamı<br />Üst Yönetici'
      };
    }
  }

  return { data, suggestedPreset, templateId, birimId, needsBirimFetch };
}

export function attachOlguTemplateBridge(
  editor: ResmiYaziEditor,
  targetEl: HTMLElement,
  instanceName: string
): OlguBridgeHandle | null {
  // ŞABLONLAR yönetim ekranındaki editörlere asla dokunma!
  if (!instanceName || instanceName.startsWith('html_template_')) {
    return null;
  }

  // Ek İçerik veya mahalle tanıtım editörleri tekil alan olduğu için otomatik antet takma (kullanıcı isterse araç çubuğundan açabilir)
  const isMainDocumentEditor =
    instanceName === 'editor1' ||
    instanceName === 'editor1ebyspdf';

  if (!isMainDocumentEditor) {
    return null;
  }

  const doc = targetEl.ownerDocument || document;
  const win = typeof window !== 'undefined' ? (window as any) : null;
  const ekInstanceName = instanceName === 'editor1ebyspdf' ? 'editor2ebyspdf' : 'editor2';
  let destroyed = false;
  let debounceTimer: any = null;
  let ekPollTimer: any = null;
  let boundEkInstance: any = null;
  let isSyncingEkIcerik = false;
  let manualPresetOverride: string | null = null;
  const observers: MutationObserver[] = [];

  const applyUpdate = () => {
    if (destroyed || editor.state === 'destroyed') return;
    try {
      if (!editor.isLockedTemplateActive() && editor.getPagination().getLockedTemplate() !== null) {
        // Kullanıcı şablon modunu araç çubuğundan manuel kapattıysa üzerine yazma
        return;
      }

      const extracted = extractOlguDocumentData(targetEl, instanceName);
      const presetKey = manualPresetOverride || extracted.suggestedPreset;
      const targetTemplateId = manualPresetOverride
        ? (OLGU_TEMPLATE_PRESETS[manualPresetOverride]?.id || extracted.templateId)
        : extracted.templateId;
      const cachedServerTpl = getCachedServerTemplate(targetTemplateId);

      const spec = buildLockedTemplateFromPreset(
        presetKey,
        extracted.data,
        cachedServerTpl || undefined
      );
      editor.setLockedTemplate(spec);

      if (
        extracted.needsBirimFetch &&
        extracted.birimId &&
        !hasFreshBirimCache(extracted.birimId) &&
        typeof win?.jQuery?.ajax === 'function'
      ) {
        fetchOlguBirimById(extracted.birimId).then((fetchedBirim) => {
          if (!fetchedBirim || destroyed || editor.state === 'destroyed') return;
          scheduleUpdate();
        });
      }

      if (
        targetTemplateId &&
        !hasFreshCacheEntry(targetTemplateId) &&
        !serverTemplateAuthBlocked &&
        typeof win?.jQuery?.ajax === 'function'
      ) {
        fetchOlguServerTemplate(targetTemplateId).then((serverTpl) => {
          if (!serverTpl || destroyed || editor.state === 'destroyed') return;
          try {
            if (!editor.isLockedTemplateActive() && editor.getPagination().getLockedTemplate() !== null) {
              return;
            }
            const activeSelNode = doc.getSelection?.()?.anchorNode;
            const activeSelEl = activeSelNode
              ? (activeSelNode.nodeType === Node.ELEMENT_NODE ? (activeSelNode as HTMLElement) : activeSelNode.parentElement)
              : null;
            if (activeSelEl?.closest('[data-rye-ek-icerik-editable="true"]')) {
              scheduleUpdate();
              return;
            }
            const latest = extractOlguDocumentData(targetEl, instanceName);
            const curPresetKey = manualPresetOverride || latest.suggestedPreset;
            editor.setLockedTemplate(
              buildLockedTemplateFromPreset(curPresetKey, latest.data, serverTpl)
            );
          } catch (err) {
            console.warn('[OlguTemplateBridge] server template apply skipped:', err);
          }
        });
      }
    } catch (err) {
      console.warn('[OlguTemplateBridge] applyUpdate skipped:', err);
    }
  };

  const scheduleUpdate = () => {
    if (destroyed) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(applyUpdate, 200);
  };

  installBelgeDetayNetworkListener();

  // İlk açılışta şablonu uygula
  applyUpdate();

  const onBelgeDetayLoaded = () => {
    if (destroyed) return;
    scheduleUpdate();
  };
  win?.addEventListener?.('oldstyle:olgu-belge-detay', onBelgeDetayLoaded);

  // Çift yönlü Ek İçerik senkronizasyonu (editor1 satır içi <-> editor2)
  const syncToEkInstance = (html: string) => {
    if (destroyed || isSyncingEkIcerik) return;
    isSyncingEkIcerik = true;
    try {
      const ekInst = win?.CKEDITOR?.instances?.[ekInstanceName];
      if (ekInst && typeof ekInst.setData === 'function') {
        const curData = typeof ekInst.getData === 'function' ? ekInst.getData() : '';
        if (curData !== html) {
          ekInst.setData(html);
        }
        ekInst.updateElement?.();
      }
      const ctx = tryGetBelgeDuzenleModel();
      if (ctx?.belge && typeof ctx.belge.set === 'function') {
        ctx.belge.set('EkIcerikString', html);
      } else if (ctx?.belge) {
        ctx.belge.EkIcerikString = html;
      }
    } finally {
      isSyncingEkIcerik = false;
    }
  };

  editor.on('ekIcerikChange', syncToEkInstance);

  const onExternalEkChange = () => {
    if (destroyed || isSyncingEkIcerik) return;
    scheduleUpdate();
  };

  const bindEkInstance = (): boolean => {
    if (destroyed) return true;
    const ekInst = win?.CKEDITOR?.instances?.[ekInstanceName];
    if (!ekInst || typeof ekInst.on !== 'function') return false;
    if (boundEkInstance === ekInst) return true;
    boundEkInstance = ekInst;
    ekInst.on('change', onExternalEkChange);
    ekInst.on('dataReady', onExternalEkChange);
    scheduleUpdate();
    return true;
  };

  if (!bindEkInstance() && typeof setInterval !== 'undefined') {
    let tries = 0;
    ekPollTimer = setInterval(() => {
      tries++;
      if (bindEkInstance() || tries >= 25 || destroyed) {
        clearInterval(ekPollTimer);
        ekPollTimer = null;
      }
    }, 150);
  }

  // Form alanları (Sayı, Konu, Tarih, vb.) değiştiğinde güncelle
  const modalRoot = targetEl.closest('.modal.bootstrap-dialog') || doc.body;
  const onFormChange = (e: Event) => {
    const t = e.target as HTMLElement | null;
    if (t && editor.container.contains(t)) return;
    scheduleUpdate();
  };

  modalRoot?.addEventListener('input', onFormChange, true);
  modalRoot?.addEventListener('change', onFormChange, true);

  // İlgi, Ek, Dağıtım, İmza tablolarındaki satır değişimlerini gözle
  const tableIds = [
    '#belgeDuzenle-ilgiler-table tbody',
    '#belgeDuzenle-ekler-table tbody',
    '#belgeDuzenle-dagitimlar-table tbody',
    '#belgeDuzenle-belgeonaylari-table tbody'
  ];

  if (typeof MutationObserver !== 'undefined') {
    tableIds.forEach((sel) => {
      const tbody = doc.querySelector(sel);
      if (tbody) {
        const obs = new MutationObserver(scheduleUpdate);
        obs.observe(tbody, { childList: true, subtree: true, characterData: true });
        observers.push(obs);
      }
    });
  }

  // Editör içinden manuel şablon değiştirme veya yenileme için yardımcı bağla
  (editor as any)._olguBridgeRefresh = (presetKey?: string) => {
    if (presetKey) {
      manualPresetOverride = presetKey;
      const manualId = OLGU_TEMPLATE_PRESETS[presetKey.toUpperCase()]?.id;
      if (manualId) {
        SERVER_TEMPLATE_CACHE.delete(manualId);
      }
    }
    const latest = extractOlguDocumentData(targetEl, instanceName);
    const resolvedKey = manualPresetOverride || latest.suggestedPreset;
    const targetTemplateId = manualPresetOverride
      ? (OLGU_TEMPLATE_PRESETS[manualPresetOverride.toUpperCase()]?.id || latest.templateId)
      : latest.templateId;
    const spec = buildLockedTemplateFromPreset(resolvedKey, latest.data);
    editor.setLockedTemplate(spec);

    if (
      latest.needsBirimFetch &&
      latest.birimId &&
      !hasFreshBirimCache(latest.birimId) &&
      typeof win?.jQuery?.ajax === 'function'
    ) {
      fetchOlguBirimById(latest.birimId).then((fetchedBirim) => {
        if (!fetchedBirim || destroyed || editor.state === 'destroyed') return;
        scheduleUpdate();
      });
    }

    if (targetTemplateId && !serverTemplateAuthBlocked && typeof win?.jQuery?.ajax === 'function') {
      fetchOlguServerTemplate(targetTemplateId).then((serverTpl) => {
        if (!serverTpl || destroyed || editor.state === 'destroyed') return;
        const refreshed = extractOlguDocumentData(targetEl, instanceName);
        const activeKey = manualPresetOverride || refreshed.suggestedPreset;
        editor.setLockedTemplate(
          buildLockedTemplateFromPreset(activeKey, refreshed.data, serverTpl)
        );
      });
    }
  };

  return {
    refresh: applyUpdate,
    destroy: () => {
      destroyed = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      if (ekPollTimer) clearInterval(ekPollTimer);
      editor.off?.('ekIcerikChange', syncToEkInstance);
      win?.removeEventListener?.('oldstyle:olgu-belge-detay', onBelgeDetayLoaded);
      boundEkInstance?.removeListener?.('change', onExternalEkChange);
      boundEkInstance?.removeListener?.('dataReady', onExternalEkChange);
      boundEkInstance = null;
      modalRoot?.removeEventListener('input', onFormChange, true);
      modalRoot?.removeEventListener('change', onFormChange, true);
      observers.forEach((o) => o.disconnect());
      observers.length = 0;
    }
  };
}
