import { ResmiYaziEditor } from '../core/Editor';
import {
  OlguTemplateData,
  buildLockedTemplateFromPreset
} from '../core/TemplateFrame';

export interface OlguBridgeHandle {
  refresh: () => void;
  destroy: () => void;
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

function tryGetBelgeDuzenleModel(): { belge?: any; birim?: any; dtsIlgiler?: any; dtsEkler?: any; dtsDagitimlar?: any; dsBelgeOnaylari?: any } | null {
  try {
    const win = window as any;
    if (typeof win.require === 'function' && win.require.defined && win.require.defined('modules/ebys/belge-duzenle')) {
      const view = win.require('modules/ebys/belge-duzenle');
      const m = view?.model;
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

export function extractOlguDocumentData(
  targetEl: HTMLElement,
  instanceName?: string
): {
  data: OlguTemplateData;
  suggestedPreset: string;
} {
  const doc = targetEl.ownerDocument || document;
  const scopeRoot: ParentNode =
    targetEl.closest('.modal.bootstrap-dialog') ||
    doc;

  const modelCtx = tryGetBelgeDuzenleModel();
  const belge = modelCtx?.belge;
  const birim = modelCtx?.birim;

  // Logo URL
  const logoImg = doc.querySelector<HTMLImageElement>('.page-logo img.logo-default');
  const logoUrl = logoImg?.getAttribute('src') || logoImg?.src || 'img/logo-wide.png';

  // Belge Türü
  const belgeTuruEl =
    scopeRoot.querySelector('[data-bind*="belge.BelgeTuru.Tanim"]') ||
    doc.querySelector('[data-bind*="belge.BelgeTuru.Tanim"]');
  const belgeTuru = (belge?.BelgeTuru?.Tanim || belgeTuruEl?.textContent || '').trim();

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

  const sayiRaw = (belge?.BelgeNo || sayiInput?.value || birim?.SayiOneki || '').trim();
  const tarihRaw = (belge?.BelgeTarihi || tarihInput?.value || '').trim();
  const konuRaw = (belge?.Konu || konuInput?.value || '').trim();

  // Öncelik & Gizlilik
  const oncelikRaw = readKendoValue('[data-bind*="belge.OncelikDerecesiKodu"]', scopeRoot) ||
    readKendoValue('[data-bind*="belge.OncelikDerecesiKodu"]', doc);
  const gizlilikRaw = readKendoValue('[data-bind*="belge.GizlilikDerecesiKodu"]', scopeRoot) ||
    readKendoValue('[data-bind*="belge.GizlilikDerecesiKodu"]', doc);

  const oncelik = /normal/i.test(oncelikRaw) ? '' : oncelikRaw.toUpperCase();
  const gizlilik = /tasnif|normal|yok/i.test(gizlilikRaw) ? '' : gizlilikRaw.toUpperCase();

  // Birim bilgileri
  const kurumAdi = (birim?.UstBirimTanimi || 'KEMALPAŞA BELEDİYESİ').trim();
  const yaziBasligi = (birim?.BaslikTanimi || birim?.Tanim || 'Bilgi İşlem Müdürlüğü').trim();

  // İlgiler (#belgeDuzenle-ilgiler-table)
  const ilgiLines: string[] = [];
  const dsIlgiler = modelCtx?.dtsIlgiler?.data ? modelCtx.dtsIlgiler.data() : null;
  if (dsIlgiler && dsIlgiler.length > 0) {
    for (let i = 0; i < dsIlgiler.length; i++) {
      const row = dsIlgiler[i];
      const harf = row.Etiket || String.fromCharCode(97 + i);
      const tanim = (row.Tanim || '').trim();
      if (tanim) ilgiLines.push(`${escapeHtml(String(harf))}) ${escapeHtml(tanim)}`);
    }
  } else {
    const rows = doc.querySelectorAll('#belgeDuzenle-ilgiler-table tbody tr');
    rows.forEach((tr, idx) => {
      const cells = tr.querySelectorAll('td');
      if (cells.length >= 2) {
        const sira = (cells[0].textContent || String.fromCharCode(97 + idx)).trim();
        const tanim = (cells[1].textContent || '').trim();
        if (tanim) ilgiLines.push(`${escapeHtml(sira)}) ${escapeHtml(tanim)}`);
      }
    });
  }

  // Ekler (#belgeDuzenle-ekler-table)
  const ekLines: string[] = [];
  const dsEkler = modelCtx?.dtsEkler?.data ? modelCtx.dtsEkler.data() : null;
  if (dsEkler && dsEkler.length > 0) {
    for (let i = 0; i < dsEkler.length; i++) {
      const row = dsEkler[i];
      const sira = row.SiraNo || i + 1;
      const tanim = (row.Tanim || '').trim();
      if (tanim) ekLines.push(`${escapeHtml(String(sira))}- ${escapeHtml(tanim)}`);
    }
  } else {
    const rows = doc.querySelectorAll('#belgeDuzenle-ekler-table tbody tr');
    rows.forEach((tr, idx) => {
      const cells = tr.querySelectorAll('td');
      if (cells.length >= 2) {
        const sira = (cells[0].textContent || String(idx + 1)).trim();
        const tanim = (cells[1].textContent || '').trim();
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
  const dsDagitim = modelCtx?.dtsDagitimlar?.data ? modelCtx.dtsDagitimlar.data() : null;
  if (dsDagitim && dsDagitim.length > 0) {
    for (let i = 0; i < dsDagitim.length; i++) {
      const row = dsDagitim[i];
      const alici = (row.Alici || '').trim();
      const neden = (row.GondermeNedeniTanimi || 'Gereği').trim();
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

  const dsOnay = modelCtx?.dsBelgeOnaylari?.data ? modelCtx.dsBelgeOnaylari.data() : null;
  if (dsOnay && dsOnay.length > 0) {
    for (let i = 0; i < dsOnay.length; i++) {
      const row = dsOnay[i];
      const tur = String(row.TurTanimi || '').trim();
      const kisi = String(row.KullaniciTanimi || '').trim();
      const unvan = String(row.Unvan || row.KullaniciUnvani || '').trim();
      const formatted = unvan
        ? `${escapeHtml(kisi)}<br />${escapeHtml(unvan)}`
        : parsePersonWithTitle(kisi);

      if (/olur/i.test(tur)) {
        olurlar.push(formatted);
      } else if (/arz/i.test(tur)) {
        arzlar.push(formatted);
      } else if (/paraf/i.test(tur)) {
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
    (doc.querySelector('.username')?.textContent || '').trim();
  const parsedBilgi = parsePersonWithTitle(bilgiAlinacakText).split('<br />');
  const bilgiKisi = parsedBilgi[0] || escapeHtml(bilgiAlinacakText);
  const bilgiUnvan = parsedBilgi[1] || `${escapeHtml(yaziBasligi)} Personeli`;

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
      KurumKepHesabi: 'kemalpasabel@hs01.kep.tr',
      BilgiAlinacakKisi: bilgiKisi,
      BilgiAlinacakKisiUnvani: bilgiUnvan,
      BilgiAlinacakKisiTelefonu: ''
    },
    Birim: {
      Adres1: escapeHtml(birim?.Adres1 || 'Mehmet Akif Ersoy Mahallesi İnönü Caddesi No:111'),
      Adres2: escapeHtml(birim?.Adres2 || 'Kemalpaşa/İzmir'),
      TelefonNo1: escapeHtml(birim?.TelefonNo1 || '444 8877'),
      FaksNo: escapeHtml(birim?.FaksNo || '0232 8781031'),
      EPosta: escapeHtml(birim?.EPosta || 'bilgiislem@izmir-kemalpasa.bel.tr'),
      InternetAdresi: escapeHtml(birim?.InternetAdresi || 'www.izmir-kemalpasa.bel.tr')
    }
  };

  const hasLiveFormMetadata = Boolean(
    konuRaw ||
    ilgiLines.length > 0 ||
    ekLines.length > 0 ||
    imzaMetinleri.length > 0 ||
    olurlar.length > 0
  );

  if (win) {
    if (hasLiveFormMetadata) {
      win.__OLDSTYLE_LAST_OLGU_DOC__ = { data, suggestedPreset };
    } else if (win.__OLDSTYLE_LAST_OLGU_DOC__?.data) {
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

  return { data, suggestedPreset };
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
    if (!editor.isLockedTemplateActive() && editor.getPagination().getLockedTemplate() !== null) {
      // Kullanıcı şablon modunu araç çubuğundan manuel kapattıysa üzerine yazma
      return;
    }

    const { data, suggestedPreset } = extractOlguDocumentData(targetEl, instanceName);
    const presetKey = manualPresetOverride || suggestedPreset;
    const spec = buildLockedTemplateFromPreset(presetKey, data);
    editor.setLockedTemplate(spec);
  };

  const scheduleUpdate = () => {
    if (destroyed) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(applyUpdate, 200);
  };

  // İlk açılışta şablonu uygula
  applyUpdate();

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
    }
    const { data, suggestedPreset } = extractOlguDocumentData(targetEl, instanceName);
    const spec = buildLockedTemplateFromPreset(manualPresetOverride || suggestedPreset, data);
    editor.setLockedTemplate(spec);
  };

  return {
    refresh: applyUpdate,
    destroy: () => {
      destroyed = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      if (ekPollTimer) clearInterval(ekPollTimer);
      editor.off?.('ekIcerikChange', syncToEkInstance);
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
