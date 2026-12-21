import { ResmiYaziEditor, EditorConfig } from '../core/Editor';
import { attachOlguTemplateBridge, OlguBridgeHandle } from './OlguTemplateBridge';

/**
 * ============================================================================
 * CKEDITOR 4 & OLGU EBYS (KEMALPAŞA BELEDİYESİ) UYUMLULUK ADAPTÖRÜ (SHIM)
 * ============================================================================
 * Bu adaptör; Olgu EBYS (Single Page Application - RequireJS + Metronic + Kendo UI)
 * ve tüm CKEditor 4 entegrasyonlu kurumsal sistemlerde CKEditor 4.x API'sini
 * birebir taklit ederek ResmiYaziEditor'ü sıfır kod değişikliğiyle (drop-in)
 * çalıştırır.
 */

export interface CKEditorEventData {
  editor: CKEditorInstanceShim;
  data?: any;
  name?: string;
}

function isEmptyEditorHtml(html: string): boolean {
  if (!html || !html.trim()) return true;
  if (/<(img|table|hr|svg|iframe|video|audio|object|embed)\b/i.test(html)) {
    return false;
  }
  const stripped = html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;|&#160;/gi, '')
    .replace(/[\u200B\uFEFF\s]/g, '');
  return stripped.length === 0;
}

export class CKEditorInstanceShim {
  public id: string;
  public name: string;
  public element: HTMLElement;
  public container!: HTMLElement;
  public editor: ResmiYaziEditor;
  public status: 'unloaded' | 'loaded' | 'ready' | 'destroyed' = 'loaded';
  public readOnly: boolean = false;
  public document: Document;
  public window: Window;
  public config: any;

  private listeners: Map<string, Set<Function>> = new Map();
  private initialData: string = '';
  private isDirtyFlag: boolean = false;
  private attrObserver: MutationObserver | null = null;
  private templateBridge: OlguBridgeHandle | null = null;
  private fullscreenModalEl: HTMLElement | null = null;
  private fullscreenObserver: MutationObserver | null = null;

  constructor(element: HTMLElement, name: string, userConfig: any = {}) {
    this.element = element;
    this.name = name;
    this.id = name;
    this.config = userConfig || {};
    this.document = element.ownerDocument || document;
    this.window = this.document.defaultView || window;

    // Hedef elemandaki başlangıç içeriğini al
    let initialContent = '';
    if (this.config.initialData !== undefined) {
      initialContent = this.config.initialData;
    } else if (element instanceof HTMLTextAreaElement) {
      initialContent = element.value;
    } else {
      initialContent = element.innerHTML;
    }
    this.initialData = initialContent;

    const globalCfg = ((typeof window !== 'undefined' && (window as any).CKEDITOR?.config) || CKEDITOR_SHIM.config || {});
    const rawFontSize = userConfig.fontSize || globalCfg.fontSize_defaultLabel || '12pt';
    const normalizedFontSize = /^\d+(\.\d+)?$/.test(String(rawFontSize).trim())
      ? `${String(rawFontSize).trim()}pt`
      : String(rawFontSize);
    const isEkIcerikInstance = name === 'editor2' || name === 'editor2ebyspdf';
    const shouldForceEditableForEkIcerik = (): boolean => {
      if (!isEkIcerikInstance || userConfig.readOnly) return false;
      const mainId = name === 'editor2ebyspdf' ? 'editor1ebyspdf' : 'editor1';
      const mainEl = this.document.getElementById(mainId);
      if (!mainEl) return false;
      if (mainEl instanceof HTMLTextAreaElement) {
        return !mainEl.disabled && !mainEl.readOnly;
      }
      return true;
    };

    const initialReadOnly = shouldForceEditableForEkIcerik()
      ? false
      : Boolean(
          userConfig.readOnly ||
          (element instanceof HTMLTextAreaElement && (element.disabled || element.readOnly))
        );

    // ResmiYaziEditor konfigürasyonuna dönüştür
    const editorConfig: EditorConfig = {
      initialData: initialContent,
      readOnly: initialReadOnly,
      fontFamily: userConfig.fontFamily || userConfig.font_default || globalCfg.font_defaultLabel || 'Times New Roman',
      fontSize: normalizedFontSize,
      lineHeight: userConfig.lineHeight || '1.15',
      pageMargin: userConfig.pageMargin || '1.5cm 1.5cm 0.5cm 1.5cm',
      paragraphSpacing: userConfig.paragraphSpacing || '0pt',
      firstLineIndent: userConfig.firstLineIndent || '1.25cm'
    };

    this.readOnly = Boolean(editorConfig.readOnly);

    // Editör nesnesini oluştur
    this.editor = new ResmiYaziEditor(element, editorConfig);
    this.container = (this.editor as any).container || element.nextElementSibling as HTMLElement;

    // Özel yükseklik tanımlıysa uygula (userConfig.height veya CKEDITOR.config.height)
    // Not: "Düzenle..." / "İçerik Düzenle" (editor1ebyspdf / editor2ebyspdf) açıldığında
    // modalı YALNIZCA editör paneli görünürken (isEdit === true) tam ekran yap;
    // PDF Önizleme modunda (#ebys-belge-pdf görünürken) orijinal Olgu modalına dokunma!
    const isPdfModalEditor = name === 'editor1ebyspdf' || name === 'editor2ebyspdf';
    if (isPdfModalEditor) {
      const modalEl = element.closest<HTMLElement>('.modal.bootstrap-dialog');
      const portletEl = element.closest<HTMLElement>('.portlet');
      if (modalEl) {
        this.fullscreenModalEl = modalEl;
        const syncFullscreenState = () => {
          if (this.status === 'destroyed') return;
          const pdfPane = modalEl.querySelector<HTMLElement>('#ebys-belge-pdf');
          const isPdfPreviewVisible = Boolean(
            pdfPane &&
            pdfPane.style.display !== 'none' &&
            this.window.getComputedStyle(pdfPane).display !== 'none'
          );
          const isEditorPortletHidden = Boolean(
            portletEl &&
            (portletEl.style.display === 'none' || this.window.getComputedStyle(portletEl).display === 'none')
          );
          const shouldBeFullscreen = !isPdfPreviewVisible && !isEditorPortletHidden;
          modalEl.classList.toggle('rye-olgu-fullscreen-modal', shouldBeFullscreen);
        };

        syncFullscreenState();

        if (typeof MutationObserver !== 'undefined') {
          const obs = new MutationObserver(() => syncFullscreenState());
          if (portletEl) {
            obs.observe(portletEl, { attributes: true, attributeFilter: ['style', 'class'] });
          }
          const pdfPane = modalEl.querySelector<HTMLElement>('#ebys-belge-pdf');
          if (pdfPane) {
            obs.observe(pdfPane, { attributes: true, attributeFilter: ['style', 'class'] });
          }
          this.fullscreenObserver = obs;
        }
      }
    }

    const effectiveHeight = !isPdfModalEditor
      ? (userConfig.height !== undefined ? userConfig.height : globalCfg.height)
      : undefined;
    if (effectiveHeight !== undefined && effectiveHeight !== null && this.container) {
      this.container.style.height = typeof effectiveHeight === 'number'
        ? `${effectiveHeight}px`
        : String(effectiveHeight);
    }
    if (userConfig.width && this.container) {
      this.container.style.width = typeof userConfig.width === 'number'
        ? `${userConfig.width}px`
        : String(userConfig.width);
    }

    // Kendo MVVM enabled/disabled bağlaması değiştiğinde salt-okunur durumunu senkronize et
    if (typeof MutationObserver !== 'undefined' && element instanceof HTMLTextAreaElement) {
      this.attrObserver = new MutationObserver(() => {
        if (shouldForceEditableForEkIcerik()) {
          if (this.readOnly) this.setReadOnly(false);
          return;
        }
        this.setReadOnly(Boolean(element.disabled || element.readOnly));
      });
      this.attrObserver.observe(element, {
        attributes: true,
        attributeFilter: ['disabled', 'readonly']
      });
    }

    // Olgu EBYS Kilitli Canlı Şablon Önizleme Köprüsü (html_template_* yönetim ekranı hariç)
    const winAny = typeof window !== 'undefined' ? (window as any) : null;
    const isOlguContext = Boolean(
      winAny?.olgu ||
      this.document.getElementById('belgeDuzenle-ilgiler-table') ||
      name === 'editor1' ||
      name === 'editor1ebyspdf'
    );
    if (isOlguContext && !name.startsWith('html_template_')) {
      try {
        this.templateBridge = attachOlguTemplateBridge(this.editor, element, name);
      } catch (err) {
        console.warn('[CKEditorShim] OlguTemplateBridge başlatılamadı:', err);
      }
    }

    // Değişiklik dinleyicisi
    this.editor.on('change', () => {
      this.isDirtyFlag = true;
      this.updateElement();
      this.fire('change');
    });

    // Hazır olma durumu
    this.status = 'ready';
    if (userConfig.startupFocus) {
      setTimeout(() => this.focus(), 50);
    }
  }

  /**
   * CKEditor 4: getData()
   * Editörün güncel HTML içeriğini döndürür.
   */
  getData(): string {
    const raw = this.editor ? this.editor.getData() : '';
    return isEmptyEditorHtml(raw) ? '' : raw;
  }

  /**
   * CKEditor 4: setData(html, callback)
   * İçeriği günceller ve varsa callback'i tetikler.
   */
  setData(html: string, callback?: Function): void {
    if (this.editor) {
      this.editor.setData(html || '');
      this.initialData = html || '';
      this.isDirtyFlag = false;
      this.updateElement();
      this.fire('dataReady');
      if (typeof callback === 'function') {
        setTimeout(() => callback.call(this), 0);
      }
    }
  }

  /**
   * CKEditor 4: insertHtml(html)
   * İmleç konumuna veya aktif sayfaya HTML ekler.
   */
  insertHtml(html: string): void {
    if (this.editor) {
      this.editor.execute('insertHtml', html);
      this.updateElement();
    }
  }

  /**
   * CKEditor 4: insertText(text)
   * İmleç konumuna düz metin ekler.
   */
  insertText(text: string): void {
    if (this.editor) {
      this.editor.execute('insertText', text);
      this.updateElement();
    }
  }

  /**
   * CKEditor 4: updateElement()
   * Orijinal textarea'nın değerini günceller (Form submit / e-İmza akışı için kritik).
   */
  updateElement(): void {
    if (this.element instanceof HTMLTextAreaElement) {
      this.element.value = this.getData();
    }
  }

  /**
   * CKEditor 4: focus()
   */
  focus(): void {
    this.editor?.focus();
    this.fire('focus');
  }

  /**
   * CKEditor 4: destroy(noUpdate)
   */
  destroy(noUpdate: boolean = false): void {
    if (this.status === 'destroyed') return;
    this.templateBridge?.destroy();
    this.templateBridge = null;
    this.attrObserver?.disconnect();
    this.attrObserver = null;
    this.fullscreenObserver?.disconnect();
    this.fullscreenObserver = null;
    if (this.fullscreenModalEl) {
      const modalEl = this.fullscreenModalEl;
      this.fullscreenModalEl = null;
      const otherName = this.name === 'editor1ebyspdf' ? 'editor2ebyspdf' : 'editor1ebyspdf';
      const winCheck = window as any;
      const otherActive = winCheck.CKEDITOR?.instances?.[otherName];
      if (!otherActive || otherActive.status === 'destroyed') {
        modalEl.classList.remove('rye-olgu-fullscreen-modal');
      }
    }
    if (!noUpdate) {
      this.updateElement();
    }
    this.editor?.destroy();
    this.status = 'destroyed';
    this.fire('destroy');
    this.listeners.clear();

    // Global instances listesinden sil
    const win = window as any;
    if (win.CKEDITOR && win.CKEDITOR.instances) {
      delete win.CKEDITOR.instances[this.name];
      if (win.CKEDITOR.currentInstance === this) {
        win.CKEDITOR.currentInstance = null;
      }
    }
  }

  /**
   * CKEditor 4: checkDirty()
   */
  checkDirty(): boolean {
    return this.isDirtyFlag || this.getData() !== this.initialData;
  }

  /**
   * CKEditor 4: resetDirty()
   */
  resetDirty(): void {
    this.initialData = this.getData();
    this.isDirtyFlag = false;
  }

  /**
   * CKEditor 4: setReadOnly(isReadOnly)
   */
  setReadOnly(isReadOnly: boolean = true): void {
    this.readOnly = isReadOnly;
    if (isReadOnly) {
      this.editor.enableReadOnlyMode();
    } else {
      this.editor.disableReadOnlyMode();
    }
  }

  /**
   * CKEditor 4: getSnapshot()
   */
  getSnapshot(): string {
    return this.getData();
  }

  /**
   * CKEditor 4: loadSnapshot(snapshot)
   */
  loadSnapshot(snapshot: string): void {
    this.setData(snapshot);
  }

  /**
   * CKEditor 4: on(eventName, listener, priority)
   */
  on(eventName: string, listener: Function, _priority?: number): { removeListener: () => void } {
    if (!this.listeners.has(eventName)) {
      this.listeners.set(eventName, new Set());
    }
    this.listeners.get(eventName)!.add(listener);

    return {
      removeListener: () => this.removeListener(eventName, listener)
    };
  }

  /**
   * CKEditor 4: once(eventName, listener)
   */
  once(eventName: string, listener: Function): void {
    const wrapper = (...args: any[]) => {
      this.removeListener(eventName, wrapper);
      listener.apply(this, args);
    };
    this.on(eventName, wrapper);
  }

  /**
   * CKEditor 4: removeListener(eventName, listener)
   */
  removeListener(eventName: string, listener: Function): void {
    if (this.listeners.has(eventName)) {
      this.listeners.get(eventName)!.delete(listener);
    }
  }

  /**
   * CKEditor 4: fire(eventName, data)
   */
  fire(eventName: string, data?: any): boolean {
    const list = this.listeners.get(eventName);
    if (list) {
      const evtData: CKEditorEventData = {
        editor: this,
        name: eventName,
        data: data
      };
      list.forEach((cb) => {
        try {
          cb.call(this, evtData);
        } catch (err) {
          console.error(`[CKEditorShim] Error in event '${eventName}':`, err);
        }
      });
    }
    return true;
  }

  /**
   * CKEditor 4: execCommand(cmd, data)
   */
  execCommand(cmd: string, data?: any): boolean {
    const cmdMap: Record<string, string> = {
      bold: 'bold',
      italic: 'italic',
      underline: 'underline',
      strike: 'strikethrough',
      subscript: 'subscript',
      superscript: 'superscript',
      justifyleft: 'justifyLeft',
      justifycenter: 'justifyCenter',
      justifyright: 'justifyRight',
      justifyblock: 'justifyFull',
      undo: 'undo',
      redo: 'redo',
      print: 'print',
      table: 'insertTable',
      indent: 'indent',
      outdent: 'outdent',
      save: 'save'
    };

    const targetCmd = cmdMap[cmd.toLowerCase()] || cmd;
    this.editor.execute(targetCmd, data);
    return true;
  }

  getCommand(name: string): any {
    return {
      state: 1,
      exec: (data?: any) => this.execCommand(name, data)
    };
  }

  addCommand(_name: string, _def: any): void {}

  getSelection(): any {
    return (this.editor as any).selection;
  }

  ui = {
    addButton: () => {},
    add: () => {}
  };
}

/**
 * ============================================================================
 * CKEDITOR GLOBAL NESNESİ
 * ============================================================================
 */
let instanceCounter = 0;
const globalListeners: Map<string, Set<Function>> = new Map();

export const CKEDITOR_SHIM: any = {
  instances: {} as Record<string, CKEditorInstanceShim>,
  currentInstance: null as CKEditorInstanceShim | null,
  status: 'loaded',
  version: '4.22.1',
  revision: '1',
  basePath: '/',
  timestamp: 'N5UC',

  env: {
    isCompatible: true,
    ie: false,
    gecko: false,
    webkit: true,
    mac: false,
    chrome: true,
    version: 120
  },

  ENTER_P: 1,
  ENTER_BR: 2,
  ENTER_DIV: 3,

  config: {
    language: 'tr',
    skin: 'moono-lisa',
    toolbar: 'Full',
    font_defaultLabel: 'Times New Roman',
    fontSize_defaultLabel: '12'
  },

  plugins: {
    add: () => {},
    get: () => null,
    load: () => {}
  },

  stylesSet: {
    add: () => {},
    get: () => []
  },

  dtd: {},
  tools: {
    htmlEncode: (str: string) => str,
    htmlDecode: (str: string) => str
  },
  dom: {},

  getUrl: (resource: string) => resource,

  /**
   * CKEDITOR.replace(elementOrId, config)
   */
  replace: (elementOrId: string | HTMLElement, config?: any): CKEditorInstanceShim => {
    let el: HTMLElement | null = null;
    if (typeof elementOrId === 'string') {
      el = document.getElementById(elementOrId) || document.querySelector<HTMLElement>(elementOrId);
    } else {
      el = elementOrId;
    }

    if (!el) {
      throw new Error(`[CKEDITOR.replace] Eleman bulunamadı: ${elementOrId}`);
    }

    const name = el.id || el.getAttribute('name') || `editor_${++instanceCounter}`;

    // Eğer bu isimle önceden bir instance varsa, önce onu yok et
    if (CKEDITOR_SHIM.instances[name]) {
      try {
        CKEDITOR_SHIM.instances[name].destroy(true);
      } catch (e) {}
    }

    const shim = new CKEditorInstanceShim(el, name, config);
    CKEDITOR_SHIM.instances[name] = shim;
    CKEDITOR_SHIM.currentInstance = shim;

    // Global event: instanceCreated
    CKEDITOR_SHIM.fire('instanceCreated', { editor: shim });

    // Instance event ve global instanceReady event tetikle
    setTimeout(() => {
      shim.fire('instanceReady', { editor: shim });
      CKEDITOR_SHIM.fire('instanceReady', { editor: shim });
    }, 0);

    return shim;
  },

  /**
   * CKEDITOR.appendTo(target, config, data)
   */
  appendTo: (target: string | HTMLElement, config?: any, data?: string): CKEditorInstanceShim => {
    let parent: HTMLElement | null = null;
    if (typeof target === 'string') {
      parent = document.getElementById(target) || document.querySelector<HTMLElement>(target);
    } else {
      parent = target;
    }

    if (!parent) {
      throw new Error(`[CKEDITOR.appendTo] Hedef kapsayıcı bulunamadı: ${target}`);
    }

    const holder = document.createElement('div');
    parent.appendChild(holder);

    const mergedConfig = Object.assign({}, config, data !== undefined ? { initialData: data } : {});
    return CKEDITOR_SHIM.replace(holder, mergedConfig);
  },

  /**
   * CKEDITOR.inline(elementOrId, config)
   */
  inline: (elementOrId: string | HTMLElement, config?: any): CKEditorInstanceShim => {
    return CKEDITOR_SHIM.replace(elementOrId, config);
  },

  /**
   * CKEDITOR.remove(instance)
   */
  remove: (instance: CKEditorInstanceShim | string): void => {
    const name = typeof instance === 'string' ? instance : instance.name;
    const inst = CKEDITOR_SHIM.instances[name];
    if (inst) {
      inst.destroy();
      delete CKEDITOR_SHIM.instances[name];
    }
  },

  /**
   * CKEDITOR.get(name)
   */
  get: (name: string): CKEditorInstanceShim | undefined => {
    return CKEDITOR_SHIM.instances[name];
  },

  /**
   * CKEDITOR.on(eventName, listener)
   */
  on: (eventName: string, listener: Function): { removeListener: () => void } => {
    if (!globalListeners.has(eventName)) {
      globalListeners.set(eventName, new Set());
    }
    globalListeners.get(eventName)!.add(listener);

    return {
      removeListener: () => CKEDITOR_SHIM.removeListener(eventName, listener)
    };
  },

  /**
   * CKEDITOR.removeListener(eventName, listener)
   */
  removeListener: (eventName: string, listener: Function): void => {
    if (globalListeners.has(eventName)) {
      globalListeners.get(eventName)!.delete(listener);
    }
  },

  /**
   * CKEDITOR.fire(eventName, data)
   */
  fire: (eventName: string, data?: any): boolean => {
    const list = globalListeners.get(eventName);
    if (list) {
      const evtData = { name: eventName, data: data };
      list.forEach((cb) => {
        try {
          cb(evtData);
        } catch (err) {
          console.error(`[CKEDITOR.fire] Error in global event '${eventName}':`, err);
        }
      });
    }
    return true;
  }
};

/**
 * ============================================================================
 * JQUERY ADAPTÖRÜ (adapters/jquery.js yerine)
 * ============================================================================
 */
export function registerJQueryAdapter($: any): void {
  if (!$ || !$.fn) return;

  // $.fn.ckeditor
  $.fn.ckeditor = function (callbackOrConfig?: any, config?: any) {
    let callback: Function | undefined;
    let options: any = {};

    if (typeof callbackOrConfig === 'function') {
      callback = callbackOrConfig;
      options = config || {};
    } else if (typeof callbackOrConfig === 'object') {
      options = callbackOrConfig || {};
      if (typeof config === 'function') {
        callback = config;
      }
    }

    return this.each(function (this: HTMLElement) {
      const activeCK = (window as any).CKEDITOR || CKEDITOR_SHIM;
      const editor = activeCK.replace(this, options);
      if ($.fn && typeof $(this).data === 'function') {
        $(this).data('ckeditorInstance', editor);
      }
      if (callback) {
        if (editor.status === 'ready') {
          callback.call(editor, this);
        } else {
          editor.on('instanceReady', () => {
            callback!.call(editor, this);
          });
        }
      }
    });
  };

  // $.fn.ckeditorGet
  $.fn.ckeditorGet = function () {
    const el = this[0];
    if (!el) return undefined;
    const id = el.id || el.getAttribute('name');
    const activeCK = (window as any).CKEDITOR || CKEDITOR_SHIM;
    if (id && activeCK.instances && activeCK.instances[id]) {
      return activeCK.instances[id];
    }
    return typeof $(el).data === 'function' ? $(el).data('ckeditorInstance') : undefined;
  };

  // $.valHooks for textarea (Metronic / EBYS form val() erişimi için — yalnızca OldStyle örneklerinde aktif)
  if ($.valHooks) {
    const origTextareaHook = $.valHooks.textarea;
    $.valHooks.textarea = {
      get: function (elem: HTMLElement) {
        const id = elem.id || elem.getAttribute('name');
        const activeCK = (window as any).CKEDITOR || CKEDITOR_SHIM;
        const editor = id && activeCK.instances ? activeCK.instances[id] : null;
        if (editor instanceof CKEditorInstanceShim && editor.status !== 'destroyed') {
          return editor.getData();
        }
        return origTextareaHook?.get ? origTextareaHook.get(elem) : (elem as HTMLTextAreaElement).value;
      },
      set: function (elem: HTMLElement, value: any) {
        const id = elem.id || elem.getAttribute('name');
        const activeCK = (window as any).CKEDITOR || CKEDITOR_SHIM;
        const editor = id && activeCK.instances ? activeCK.instances[id] : null;
        if (editor instanceof CKEditorInstanceShim && editor.status !== 'destroyed') {
          editor.setData(value != null ? String(value) : '');
        }
        if (origTextareaHook?.set) {
          return origTextareaHook.set(elem, value);
        } else {
          (elem as HTMLTextAreaElement).value = value != null ? String(value) : '';
          return value;
        }
      }
    };
  }
}

/**
 * ============================================================================
 * GLOBAL TANIMLAR VE AMD / REQUIREJS ENTEGRASYONU
 * ============================================================================
 */
let isFocusGuardAttached = false;

function attachBootstrapFocusGuard($?: any): void {
  if (typeof document === 'undefined') return;
  const matchSelector = '.rye-find-box, .rye-modal-overlay, .rye-special-chars-overlay, .rye-menubar-panel, .rye-dropdown-menu, .rye-container';

  if (!isFocusGuardAttached) {
    isFocusGuardAttached = true;
    document.addEventListener('focusin', (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && typeof target.closest === 'function' && target.closest(matchSelector)) {
        e.stopImmediatePropagation();
      }
    }, true);
  }

  if ($ && typeof $.fn === 'object' && typeof $(document).on === 'function') {
    try {
      $(document).off('focusin.oldstyleRyeFix').on('focusin.oldstyleRyeFix', (e: any) => {
        const target = e?.target as HTMLElement | null;
        if (target && typeof target.closest === 'function' && target.closest(matchSelector)) {
          e.stopImmediatePropagation();
        }
      });
    } catch {}
  }
}

const EBYS_DOC_EDITOR_IDS = new Set([
  'editor1',
  'editor2',
  'editor1ebyspdf',
  'editor2ebyspdf'
]);

function resolveEditorTargetName(elementOrId: string | HTMLElement): string {
  if (typeof elementOrId === 'string') {
    const el = document.getElementById(elementOrId) || document.querySelector<HTMLElement>(elementOrId);
    if (el) return el.id || el.getAttribute('name') || elementOrId;
    return elementOrId.replace(/^#/, '');
  }
  if (elementOrId && typeof elementOrId === 'object') {
    return elementOrId.id || elementOrId.getAttribute?.('name') || '';
  }
  return '';
}

/**
 * Olgu SPA içinde yalnızca EBYS modülündeki belge içerik editörlerinde
 * (editor1, editor2, editor1ebyspdf, editor2ebyspdf) OldStyle Editör'ü aktif eder.
 * YKS, CRM, Şablonlar ve diğer tüm modüllerde orijinal CKEditor 4 çalışır.
 */
function shouldUseOldStyleEditor(elementOrId: string | HTMLElement): boolean {
  if (typeof window === 'undefined') return true;
  const win = window as any;
  const hash = String(window.location?.hash || '').toLowerCase();
  const isOlguSpa = Boolean(win.olgu || /#\/?modules\//i.test(hash));

  // Olgu dışındaki bağımsız sayfalarda (demo, test vb.) her zaman OldStyle aktif
  if (!isOlguSpa) return true;

  // Olgu içinde sadece EBYS modül rotasında (#/modules/ebys/...) aktif
  const isEbysRoute = /\/modules\/ebys(\/|$|\?)/i.test(hash) || /^#\/?ebys(\/|$|\?)/i.test(hash);
  if (!isEbysRoute) return false;

  const name = resolveEditorTargetName(elementOrId);
  return EBYS_DOC_EDITOR_IDS.has(name);
}

function detectOriginalCKEditorUrl(): string | null {
  if (typeof document === 'undefined') return null;
  const ckRegex = /\/plugins\/ckeditor[^/]*\/ckeditor\.js(\?.*)?$/i;
  const curScript = document.currentScript as HTMLScriptElement | null;
  if (curScript?.src && /^https?:\/\//i.test(curScript.src) && ckRegex.test(curScript.src)) {
    return curScript.src;
  }
  const scripts = document.querySelectorAll<HTMLScriptElement>('script[src]');
  for (let i = scripts.length - 1; i >= 0; i--) {
    const src = scripts[i].src;
    if (src && /^https?:\/\//i.test(src) && ckRegex.test(src)) {
      return src;
    }
  }
  return null;
}

function loadAndPatchOriginalCKEditor(): any | null {
  if (typeof window === 'undefined' || typeof XMLHttpRequest === 'undefined') return null;
  const origUrl = detectOriginalCKEditorUrl();
  if (!origUrl) return null;

  const win = window as any;
  const sep = origUrl.indexOf('?') === -1 ? '?' : '&';
  const bypassUrl = `${origUrl}${sep}oldstyle_orig=1`;
  const origBasePath = origUrl.replace(/[^/]*(\?.*)?$/, '');

  try {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', bypassUrl, false);
    xhr.send(null);
    if (xhr.status < 200 || xhr.status >= 300 || !xhr.responseText || xhr.responseText.length < 1000) {
      return null;
    }

    const prevBasePath = win.CKEDITOR_BASEPATH;
    try {
      win.CKEDITOR_BASEPATH = origBasePath;
      delete win.CKEDITOR;
      (0, eval)(xhr.responseText);
    } finally {
      if (prevBasePath === undefined) {
        delete win.CKEDITOR_BASEPATH;
      } else {
        win.CKEDITOR_BASEPATH = prevBasePath;
      }
    }

    const nativeCK = win.CKEDITOR;
    if (!nativeCK || typeof nativeCK.replace !== 'function') {
      return null;
    }

    const origReplace = nativeCK.replace.bind(nativeCK);
    const origInline = typeof nativeCK.inline === 'function' ? nativeCK.inline.bind(nativeCK) : origReplace;
    const origAppendTo = typeof nativeCK.appendTo === 'function' ? nativeCK.appendTo.bind(nativeCK) : null;
    const origRemove = typeof nativeCK.remove === 'function' ? nativeCK.remove.bind(nativeCK) : null;

    const mountOldStyleOnNative = (elementOrId: string | HTMLElement, config?: any): CKEditorInstanceShim => {
      let el: HTMLElement | null = null;
      if (typeof elementOrId === 'string') {
        el = document.getElementById(elementOrId) || document.querySelector<HTMLElement>(elementOrId);
      } else {
        el = elementOrId;
      }
      if (!el) {
        throw new Error(`[CKEDITOR.replace] Eleman bulunamadı: ${elementOrId}`);
      }
      const name = el.id || el.getAttribute('name') || `editor_${++instanceCounter}`;
      if (nativeCK.instances && nativeCK.instances[name]) {
        try {
          nativeCK.instances[name].destroy(true);
        } catch {}
      }
      const shim = new CKEditorInstanceShim(el, name, config);
      nativeCK.instances[name] = shim;
      nativeCK.currentInstance = shim;
      if (typeof nativeCK.fire === 'function') {
        try { nativeCK.fire('instanceCreated', { editor: shim }); } catch {}
      }
      setTimeout(() => {
        shim.fire('instanceReady', { editor: shim });
        if (typeof nativeCK.fire === 'function') {
          try { nativeCK.fire('instanceReady', { editor: shim }); } catch {}
        }
      }, 0);
      return shim;
    };

    nativeCK.replace = (elementOrId: string | HTMLElement, config?: any) => {
      if (shouldUseOldStyleEditor(elementOrId)) {
        return mountOldStyleOnNative(elementOrId, config);
      }
      return origReplace(elementOrId, config);
    };

    nativeCK.inline = (elementOrId: string | HTMLElement, config?: any) => {
      if (shouldUseOldStyleEditor(elementOrId)) {
        return mountOldStyleOnNative(elementOrId, config);
      }
      return origInline(elementOrId, config);
    };

    if (origAppendTo) {
      nativeCK.appendTo = (target: string | HTMLElement, config?: any, data?: string) => {
        if (shouldUseOldStyleEditor(target)) {
          let parent: HTMLElement | null =
            typeof target === 'string'
              ? (document.getElementById(target) || document.querySelector<HTMLElement>(target))
              : target;
          if (!parent) throw new Error(`[CKEDITOR.appendTo] Hedef kapsayıcı bulunamadı: ${target}`);
          const holder = document.createElement('div');
          parent.appendChild(holder);
          const mergedConfig = Object.assign({}, config, data !== undefined ? { initialData: data } : {});
          return mountOldStyleOnNative(holder, mergedConfig);
        }
        return origAppendTo(target, config, data);
      };
    }

    if (origRemove) {
      nativeCK.remove = (instance: any) => {
        if (instance instanceof CKEditorInstanceShim) {
          instance.destroy();
          if (nativeCK.instances) delete nativeCK.instances[instance.name];
          return;
        }
        return origRemove(instance);
      };
    }

    nativeCK.__OLDSTYLE_ROUTED__ = true;
    return nativeCK;
  } catch (err) {
    console.warn('[OldStyle] Orijinal CKEditor 4 yüklenemedi, tam shim moduna geçiliyor:', err);
    return null;
  }
}

export function initCKEditorShim(): void {
  if (typeof window === 'undefined') return;

  // Olgu gibi mevcut bir CKEditor 4 sunucusunda orijinal CKEditor 4'ü yükleyip
  // sadece EBYS belge editörlerini OldStyle'a yönlendir; YKS vb. modüllerde orijinal CKEditor çalışsın.
  const routedNative = loadAndPatchOriginalCKEditor();
  (window as any).CKEDITOR = routedNative || CKEDITOR_SHIM;

  // jQuery varsa adaptörü bağla
  const jq = (window as any).jQuery || (window as any).$;
  if ((window as any).jQuery) {
    registerJQueryAdapter((window as any).jQuery);
  }
  if ((window as any).$ && (window as any).$ !== (window as any).jQuery) {
    registerJQueryAdapter((window as any).$);
  }
  attachBootstrapFocusGuard(jq);

  // Olgu EBYS (RequireJS) AMD Entegrasyonu:
  // require(['ckeditor-core']) ve require(['ckeditor']) çağrılarını karşıla
  const def = (window as any).define;
  if (!(window as any).__OLDSTYLE_SKIP_AMD_AUTO_DEFINE__ && typeof def === 'function' && def.amd) {
    try {
      def('ckeditor-core', [], () => (window as any).CKEDITOR);
    } catch (e) {}

    try {
      def('ckeditor', ['jquery'], ($: any) => {
        const jq = $ || (window as any).jQuery || (window as any).$;
        if (jq) registerJQueryAdapter(jq);
        return jq;
      });
    } catch (e) {}
  }
}

// Otomatik başlat
if (typeof window !== 'undefined') {
  initCKEditorShim();
}
