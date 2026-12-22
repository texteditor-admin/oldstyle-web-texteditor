import { Emitter } from './Emitter';
import { SelectionManager } from './Selection';
import { HistoryManager } from './History';
import { CommandRegistry } from './Commands';
import { Toolbar } from '../ui/Toolbar';
import { FormatBar } from '../ui/FormatBar';
import { StatusBar } from '../ui/StatusBar';
import { FindReplaceBox } from '../ui/FindReplaceModal';
import { ModalLauncher, ModalOptions } from '../modal/ModalLauncher';
import { CollaborationManager, CollaborationConfig } from './Collaboration';
import { PaginationManager, PaginationChangeMeta } from './Pagination';
import { PrintManager } from '../utils/PrintManager';
import {
  LockedTemplateSpec,
  OlguTemplateData,
  buildLockedTemplateFromPreset
} from './TemplateFrame';

export interface EditorConfig {
  initialData?: string;
  placeholder?: string;
  pageMargin?: string;
  lineHeight?: string;
  paragraphSpacing?: string;
  firstLineIndent?: string;
  fontFamily?: string;
  fontSize?: string;
  readOnly?: boolean;
  toolbar?: string[];
  hideFormatBar?: boolean;
  hideStatusBar?: boolean;
  collaboration?: CollaborationConfig;
  lockedTemplate?: LockedTemplateSpec | null;
}

export class ResmiYaziEditor extends Emitter {
  public static lastActiveInstance: ResmiYaziEditor | null = null;
  private static isGlobalListenerAttached: boolean = false;
  public state: 'initializing' | 'ready' | 'destroyed' = 'initializing';
  public isReadOnly: boolean = false;

  public container: HTMLElement;
  public editable: HTMLElement;
  private targetElement: HTMLElement;
  private scrollArea: HTMLElement;
  private sourceTextarea: HTMLTextAreaElement;
  private isSourceMode: boolean = false;

  private mainArea: HTMLElement;
  private thumbnailsPanel: HTMLElement;
  private isThumbnailsOpen: boolean = false;
  private currentZoom: string = 'width';

  private selection: SelectionManager;
  private history: HistoryManager;
  private commands: CommandRegistry;
  private toolbar: Toolbar;
  private formatBar: FormatBar | null = null;
  private statusBar: StatusBar | null = null;
  private findBox: FindReplaceBox;
  private collaboration: CollaborationManager | null = null;
  private pagination!: PaginationManager;
  private resizeObserver: ResizeObserver | null = null;
  private lastObservedWidth: number = 0;
  private uiSyncRafId: number | null = null;
  private dataSyncTimer: any = null;

  private config: EditorConfig;

  constructor(target: HTMLElement, config: EditorConfig = {}) {
    super();
    this.targetElement = target;
    this.config = config;

    // Build the editor DOM structure
    this.container = document.createElement('div');
    this.container.className = 'rye-container rye-wrapper';

    // Main content area for thumbnails sidebar and scroll area
    this.mainArea = document.createElement('div');
    this.mainArea.className = 'rye-main-area';

    // Thumbnails yan paneli
    this.thumbnailsPanel = document.createElement('div');
    this.thumbnailsPanel.className = 'rye-thumbnails-panel';
    this.mainArea.appendChild(this.thumbnailsPanel);

    // Scroll Area & Çok Sayfalı A4 Düzenleyici
    this.scrollArea = document.createElement('div');
    this.scrollArea.className = 'rye-scroll-area';

    this.editable = document.createElement('div');
    this.editable.className = 'rye-editable';
    this.editable.contentEditable = config.readOnly ? 'false' : 'true';
    this.editable.setAttribute('role', 'textbox');
    this.editable.setAttribute('aria-multiline', 'true');

    if (config.placeholder) {
      this.editable.setAttribute('data-placeholder', config.placeholder);
    }

    // Cumhurbaşkanlığı 2025 Resmî Yazışma Kılavuzu Standartları (Yönetmelik 7, 8, 16. Maddeler)
    const defaultPageMargin = config.pageMargin || '1.5cm 1.5cm 0.5cm 1.5cm';
    this.container.style.setProperty('--rye-page-padding', defaultPageMargin);

    const defaultLineHeight = config.lineHeight || '1.15';
    this.container.style.setProperty('--rye-line-height', defaultLineHeight);

    const defaultParaSpacing = config.paragraphSpacing || '0pt';
    this.container.style.setProperty('--rye-para-spacing', defaultParaSpacing);

    const defaultFirstLineIndent = config.firstLineIndent || '1.25cm';
    this.container.style.setProperty('--rye-first-line-indent', defaultFirstLineIndent);

    const defaultFontFamily = config.fontFamily || '"Times New Roman", Times, serif';
    this.container.style.setProperty('--rye-font-default', defaultFontFamily);

    const defaultFontSize = config.fontSize || '12pt';
    this.container.style.setProperty('--rye-font-size', defaultFontSize);

    this.scrollArea.appendChild(this.editable);
    this.mainArea.appendChild(this.scrollArea);

    // Otomatik Çok Sayfalı (Multi-Page A4) Sayfalama Yöneticisi
    this.pagination = new PaginationManager(this.editable, (current, total, meta?: PaginationChangeMeta) => {
      this.statusBar?.setPageInfo(current, total);
      const activeTpl = this.pagination.getLockedTemplate();
      this.statusBar?.setTemplateStatus(
        activeTpl && activeTpl.enabled ? activeTpl.name : null,
        total,
        Boolean(meta?.bottomOverflowed)
      );
      if (this.isThumbnailsOpen) {
        this.updateThumbnails();
      }
    });

    // Source Editor textarea
    this.sourceTextarea = document.createElement('textarea');
    this.sourceTextarea.className = 'rye-source-editor';

    // Core Managers
    this.selection = new SelectionManager(this.editable);
    this.history = new HistoryManager(
      this.editable,
      () => {
        this.onContentChange(true);
        if (this.isThumbnailsOpen) {
          this.updateThumbnails();
        }
      },
      () => this.getData(),
      (html: string) => {
        this.pagination.setData(html);
      }
    );
    this.commands = new CommandRegistry({
      editable: this.editable,
      selection: this.selection,
      history: this.history,
      container: this.container,
      getData: () => this.getData(),
      onHtmlLoaded: (html: string) => {
        this.setData(html);
      },
      onStateChange: () => {
        this.scheduleUiSync();
      },
      onAfterCommand: () => {
        const selNode = window.getSelection()?.anchorNode;
        const selEl = selNode
          ? (selNode.nodeType === Node.ELEMENT_NODE ? (selNode as HTMLElement) : selNode.parentElement)
          : null;
        const ekEditable = selEl?.closest<HTMLElement>('[data-rye-ek-icerik-editable="true"]');
        if (ekEditable) {
          ekEditable.setAttribute('data-rye-ek-dirty', '1');
          this.fire('ekIcerikChange', ekEditable.innerHTML);
          this.pagination.scheduleRepaginate();
          this.scheduleUiSync();
          return;
        }
        this.onContentChange(true);
        this.scheduleUiSync();
      }
    });

    // Format Bar (Word Şeridine dahil edildiği için varsayılan olarak kapalıdır)
    if (config.hideFormatBar === false) {
      this.formatBar = new FormatBar(this.commands);
      this.container.appendChild(this.formatBar.getElement());
    }

    // Toolbar
    this.toolbar = new Toolbar(
      this.commands,
      this.selection,
      config.toolbar,
      {
        onSourceToggle: () => this.toggleSourceMode(),
        onFindToggle: () => this.findBox.toggle(),
        onThumbnailsToggle: () => this.toggleThumbnails(),
        onHeaderClick: () => this.focusHeader(),
        onFooterClick: () => this.focusFooter(),
        onZoomChange: (zoom: string) => this.setZoom(zoom),
        onTemplateToggle: () => this.toggleLockedTemplate(),
        onTemplatePresetSelect: (presetKey: string) => {
          if (typeof (this as any)._olguBridgeRefresh === 'function') {
            this.toggleLockedTemplate(true);
            (this as any)._olguBridgeRefresh(presetKey);
          } else {
            this.setTemplatePreset(presetKey);
          }
        }
      }
    );
    this.container.appendChild(this.toolbar.getElement());

    // Add main area & source editor to container
    this.container.appendChild(this.mainArea);
    this.container.appendChild(this.sourceTextarea);

    // Find and Replace Box (Ana çalışma alanına monte edilerek menünün altında kalması önlenir)
    this.findBox = new FindReplaceBox(this.editable, () => this.onContentChange());
    this.mainArea.appendChild(this.findBox.getElement());

    // Status Bar
    if (!config.hideStatusBar) {
      this.statusBar = new StatusBar(this.editable);
      this.container.appendChild(this.statusBar.getElement());
    }

    // Initialize Content
    const hasExplicitInitialData = config.initialData !== undefined;
    const initialHtml = hasExplicitInitialData
      ? config.initialData!
      : (target instanceof HTMLTextAreaElement ? target.value : target.innerHTML);

    this.setData(hasExplicitInitialData ? initialHtml : (initialHtml || '<p>Resmi yazı metnini buraya giriniz...</p>'));

    if (config.lockedTemplate) {
      this.setLockedTemplate(config.lockedTemplate);
    }

    // Replace or attach to target
    this.mount(target);

    // Setup event listeners
    this.setupListeners();

    // Collaboration setup if provided
    if (config.collaboration) {
      this.enableCollaboration(config.collaboration);
    }

    this.state = 'ready';
    ResmiYaziEditor.lastActiveInstance = this;
    this.fire('ready', this);
  }

  private mount(target: HTMLElement): void {
    if (target instanceof HTMLTextAreaElement) {
      target.style.display = 'none';
      target.parentElement?.insertBefore(this.container, target.nextSibling);
    } else {
      target.innerHTML = '';
      target.appendChild(this.container);
    }
  }

  private setupListeners(): void {
    // Focus & Activity Tracking
    this.editable.addEventListener('focus', () => {
      ResmiYaziEditor.lastActiveInstance = this;
      this.container.classList.add('is-focused');
      try {
        document.execCommand('defaultParagraphSeparator', false, 'p');
      } catch {}
    });
    this.editable.addEventListener('blur', () => {
      this.container.classList.remove('is-focused');
    });
    this.editable.addEventListener('mousedown', () => {
      ResmiYaziEditor.lastActiveInstance = this;
    });

    // Input & Typing
    this.editable.addEventListener('input', (e: Event) => {
      const targetEl = e.target instanceof HTMLElement ? e.target : null;
      const selNode = window.getSelection()?.anchorNode;
      const selEl = selNode
        ? (selNode.nodeType === Node.ELEMENT_NODE ? (selNode as HTMLElement) : selNode.parentElement)
        : null;
      const ekEditable =
        targetEl?.closest<HTMLElement>('[data-rye-ek-icerik-editable="true"]') ||
        selEl?.closest<HTMLElement>('[data-rye-ek-icerik-editable="true"]');
      if (ekEditable) {
        ekEditable.setAttribute('data-rye-ek-dirty', '1');
        this.fire('ekIcerikChange', ekEditable.innerHTML);
        this.pagination.scheduleRepaginate();
        return;
      }

      const inputType = (e as InputEvent).inputType || '';
      const isStructuralInput =
        inputType.startsWith('insertFrom') ||
        inputType.startsWith('deleteBy') ||
        inputType === 'insertParagraph' ||
        inputType === 'historyUndo' ||
        inputType === 'historyRedo';

      this.history.record();
      this.onContentChange(isStructuralInput);
    });

    // Sayfalar arası seçim silme / kesme / yapıştırma koruması
    this.editable.addEventListener('beforeinput', (e: InputEvent) => {
      if (this.isReadOnly) return;
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
      const range = sel.getRangeAt(0);
      if (!this.editable.contains(range.commonAncestorContainer)) return;

      const anchorEl = sel.anchorNode?.nodeType === Node.ELEMENT_NODE
        ? (sel.anchorNode as HTMLElement)
        : sel.anchorNode?.parentElement;
      if (anchorEl?.closest('[data-rye-ek-icerik-editable="true"]')) return;

      if (!this.needsCustomSelectionDelete(range)) return;

      const it = e.inputType || '';
      if (it.startsWith('delete')) {
        e.preventDefault();
        this.deleteEditableRange(range);
        this.history.record(true);
        this.onContentChange(true);
      } else if (it === 'insertText' || it === 'insertCompositionText' || it === 'insertParagraph' || it === 'insertLineBreak') {
        // Seçimi sayfa/altbilgi yapısını bozmadan temizle, ardından tarayıcı karakteri temiz imlece yazsın
        this.deleteEditableRange(range);
      }
    });

    // Güvenli Kopyala / Kes / Yapıştır
    this.editable.addEventListener('copy', (e: ClipboardEvent) => {
      this.handleCopyOrCut(e, false);
    });
    this.editable.addEventListener('cut', (e: ClipboardEvent) => {
      this.handleCopyOrCut(e, true);
    });
    this.editable.addEventListener('paste', (e: ClipboardEvent) => {
      this.handlePaste(e);
    });

    // Selection changes (rAF ile birleştirilerek tuş başına çoklu layout zorlaması önlenir)
    this.editable.addEventListener('keyup', () => {
      this.selection.save();
      this.scheduleUiSync();
    });

    this.editable.addEventListener('mouseup', () => {
      this.selection.save();
      this.scheduleUiSync();
    });

    document.addEventListener('selectionchange', () => {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      if (this.editable.contains(sel.anchorNode)) {
        this.selection.save();
        this.scheduleUiSync();
      }
    });

    // Keyboard Shortcuts (hem editable üzerinde hem container üzerinde capture ile yakala)
    this.editable.addEventListener('keydown', (e: KeyboardEvent) => {
      this.handleKeyDown(e);
    });

    this.container.addEventListener('keydown', (e: KeyboardEvent) => {
      this.handleKeyDown(e);
    }, true);

    // Global belge seviyesinde yakalama:
    // Odaklanma araç çubuğu, cetvel veya masaüstü alanına kaysa dahi kısayolların kesintisiz çalışmasını garanti eder.
    if (!ResmiYaziEditor.isGlobalListenerAttached && typeof document !== 'undefined') {
      ResmiYaziEditor.isGlobalListenerAttached = true;
      document.addEventListener('keydown', (e: KeyboardEvent) => {
        const active = ResmiYaziEditor.lastActiveInstance;
        if (!active || active.state !== 'ready') return;

        const target = e.target as HTMLElement | null;
        const isInsideActiveContainer = target && active.container.contains(target);
        const isInsideEditable = target && active.editable.contains(target);
        const isBody = target === document.body;

        const modalOverlay = document.querySelector('.rye-modal-overlay.is-active');
        const isInsideModal = modalOverlay && target && modalOverlay.contains(target);

        if (isInsideActiveContainer || isInsideEditable || (isBody && document.activeElement === active.editable) || isInsideModal) {
          if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') && !target.classList.contains('rye-source-editor')) {
            const isCtrl = e.ctrlKey || e.metaKey;
            const key = (e.key || '').toLowerCase();
            const code = e.code || '';
            if (isCtrl && (code === 'KeyS' || key === 's' || code === 'KeyP' || key === 'p')) {
              active.handleKeyDown(e);
            }
            return;
          }
          active.handleKeyDown(e);
        }
      }, true);
    }

    // Source textarea sync
    this.sourceTextarea.addEventListener('input', () => {
      this.setData(this.sourceTextarea.value);
    });

    // Gizli sekme/kapsayıcı görünür olduğunda (ör. EBYS Ek İçerik sekmesi) düzeni yenile
    if (typeof ResizeObserver !== 'undefined') {
      this.lastObservedWidth = this.container.getBoundingClientRect().width;
      this.resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const width = entry.contentRect.width;
          if (width > 0 && this.lastObservedWidth === 0) {
            this.refreshLayout();
          }
          this.lastObservedWidth = width;
        }
      });
      this.resizeObserver.observe(this.container);
    }
  }

  /**
   * Klavyeden gelen tüm kısayolları ve özel tuşları (Tab, Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+Z, Ctrl+Y, Ctrl+F, Ctrl+P, Ctrl+S, Ctrl+Enter)
   * tarayıcı çakışmalarını engelleyerek (e.preventDefault & capture) yürütür.
   */
  public handleKeyDown(e: KeyboardEvent): boolean {
    if (e.defaultPrevented) return false;

    // 0. Kilitli Şablon Modu Sınır Koruması (Backspace / Delete / Ctrl+A)
    if (this.isLockedTemplateActive()) {
      const sel = window.getSelection();
      let ekEditable: HTMLElement | null = null;
      if (sel && sel.rangeCount > 0) {
        const anchorEl = sel.anchorNode?.nodeType === Node.ELEMENT_NODE
          ? (sel.anchorNode as HTMLElement)
          : sel.anchorNode?.parentElement;
        ekEditable = anchorEl?.closest<HTMLElement>('[data-rye-ek-icerik-editable="true"]') || null;
        if (anchorEl && anchorEl.closest('[data-rye-locked="true"]') && !ekEditable) {
          e.preventDefault();
          return true;
        }
      }

      if (ekEditable && sel && sel.rangeCount > 0) {
        if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.metaKey && !e.altKey && sel.isCollapsed) {
          const range = sel.getRangeAt(0);
          if (e.key === 'Backspace' && this.isCaretAtEdge(ekEditable, range, 'start')) {
            e.preventDefault();
            return true;
          }
          if (e.key === 'Delete' && this.isCaretAtEdge(ekEditable, range, 'end')) {
            e.preventDefault();
            return true;
          }
        }

        if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyA' || (e.key || '').toLowerCase() === 'a')) {
          e.preventDefault();
          e.stopPropagation();
          const r = document.createRange();
          r.selectNodeContents(ekEditable);
          sel.removeAllRanges();
          sel.addRange(r);
          this.selection.save();
          this.scheduleUiSync();
          return true;
        }
      } else {
        if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
          const range = sel.getRangeAt(0);
          if (this.editable.contains(range.commonAncestorContainer) && this.needsCustomSelectionDelete(range)) {
            if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.metaKey && !e.altKey) {
              e.preventDefault();
              this.deleteEditableRange(range);
              this.history.record(true);
              this.onContentChange(true);
              return true;
            }
            if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key.length === 1 || e.key === 'Enter')) {
              this.deleteEditableRange(range);
            }
          }
        }

        if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.metaKey && !e.altKey) {
          if (sel && sel.rangeCount > 0 && sel.isCollapsed) {
            const editableNodes = this.getAllEditableNodes();
            if (editableNodes.length > 0) {
              const range = sel.getRangeAt(0);
              if (e.key === 'Backspace') {
                const firstEditable = editableNodes[0];
                if (firstEditable.contains(range.startContainer) && this.isCaretAtEdge(firstEditable, range, 'start')) {
                  e.preventDefault();
                  return true;
                }
              } else if (e.key === 'Delete') {
                const lastEditable = editableNodes[editableNodes.length - 1];
                if (lastEditable.contains(range.endContainer) && this.isCaretAtEdge(lastEditable, range, 'end')) {
                  e.preventDefault();
                  return true;
                }
              }
            }
          }
        }

        if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyA' || (e.key || '').toLowerCase() === 'a')) {
          const editableNodes = this.getAllEditableNodes();
          if (editableNodes.length > 0 && sel) {
            e.preventDefault();
            e.stopPropagation();
            const r = document.createRange();
            r.setStartBefore(editableNodes[0]);
            r.setEndAfter(editableNodes[editableNodes.length - 1]);
            sel.removeAllRanges();
            sel.addRange(r);
            this.selection.save();
            this.scheduleUiSync();
            return true;
          }
        }
      }
    }

    // 1. Space tuşu: Satır başlarında, <br> sonrasında veya ardışık boşluklarda
    // tarayıcının boşluğu yutmasını (collapsing) engellemek için &nbsp; (\u00A0) ekle
    if (e.key === ' ' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && sel.isCollapsed) {
        const range = sel.getRangeAt(0);
        let shouldInsertNbsp = false;

        const node = range.startContainer;
        const offset = range.startOffset;

        if (node.nodeType === Node.TEXT_NODE) {
          if (offset === 0) {
            shouldInsertNbsp = true;
          } else {
            const text = node.textContent || '';
            const prevChar = text[offset - 1];
            if (prevChar === ' ' || prevChar === '\u00A0' || prevChar === '\t') {
              shouldInsertNbsp = true;
            }
          }
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          if (offset === 0) {
            shouldInsertNbsp = true;
          } else {
            const prevNode = node.childNodes[offset - 1];
            if (prevNode && (prevNode.nodeName === 'BR' || prevNode.nodeName === 'P')) {
              shouldInsertNbsp = true;
            } else if (prevNode && prevNode.nodeType === Node.TEXT_NODE) {
              const prevText = prevNode.textContent || '';
              if (prevText.endsWith(' ') || prevText.endsWith('\u00A0')) {
                shouldInsertNbsp = true;
              }
            }
          }
        }

        if (shouldInsertNbsp) {
          e.preventDefault();
          this.insertDirectText('\u00A0');
          return true;
        }
      }
    }

    // 2. Tab & Shift+Tab Klavye Davranışı:
    // Tab: Bulunulan satıra 4 karakterlik resmi girinti ekle
    // Shift+Tab: Satırdaki girintiyi geri al
    if (e.key === 'Tab') {
      const currentCell = this.selection.getCurrentCell();
      if (currentCell) {
        e.preventDefault();
        e.stopPropagation();
        const table = currentCell.closest('table');
        if (table) {
          const cells = Array.from(table.querySelectorAll<HTMLTableCellElement>('td, th'));
          const idx = cells.indexOf(currentCell);
          if (idx !== -1) {
            const nextIdx = e.shiftKey ? idx - 1 : idx + 1;
            if (nextIdx >= 0 && nextIdx < cells.length) {
              const targetCell = cells[nextIdx];
              targetCell.focus();
              const range = document.createRange();
              range.selectNodeContents(targetCell);
              range.collapse(false);
              const sel = window.getSelection();
              if (sel) {
                sel.removeAllRanges();
                sel.addRange(range);
              }
              return true;
            } else if (!e.shiftKey && idx === cells.length - 1) {
              this.execute('insertTableRowBelow');
              return true;
            }
          }
        }
        return true;
      }

      e.preventDefault();
      e.stopPropagation();
      const sel = window.getSelection();
      const isCollapsed = !sel || sel.rangeCount === 0 || sel.isCollapsed;

      if (isCollapsed) {
        if (e.shiftKey) {
          if (!this.commands.removeSpacesBeforeCursor(4)) {
            this.execute('outdent');
          }
        } else {
          this.insertDirectText('\u00A0\u00A0\u00A0\u00A0');
        }
      } else {
        if (e.shiftKey) {
          this.execute('outdent');
        } else {
          this.execute('indent');
        }
      }
      return true;
    }

    // 3. Ctrl / Meta Kısayolları
    const isCtrlOrMeta = e.ctrlKey || e.metaKey;
    if (!isCtrlOrMeta) return false;

    const key = (e.key || '').toLowerCase();
    const code = e.code || '';

    // Ctrl + B: Kalın (Bold)
    if (code === 'KeyB' || key === 'b') {
      e.preventDefault();
      e.stopPropagation();
      this.execute('bold');
      return true;
    }

    // Ctrl + I: İtalik (Italic) - Türkçe klavyede "ı", "i", "İ", "I" desteği
    if (code === 'KeyI' || key === 'i' || key === 'ı' || e.key === 'I' || e.key === 'İ') {
      e.preventDefault();
      e.stopPropagation();
      this.execute('italic');
      return true;
    }

    // Ctrl + U: Altı Çizili (Underline)
    if (code === 'KeyU' || key === 'u') {
      e.preventDefault();
      e.stopPropagation();
      this.execute('underline');
      return true;
    }

    // Ctrl + Z: Geri Al (Undo) & Redo (Ctrl+Shift+Z)
    if (code === 'KeyZ' || key === 'z') {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) {
        this.execute('redo');
      } else {
        this.execute('undo');
      }
      return true;
    }

    // Ctrl + Y: Yinele (Redo)
    if (code === 'KeyY' || key === 'y') {
      e.preventDefault();
      e.stopPropagation();
      this.execute('redo');
      return true;
    }

    // Ctrl + F: Bul ve Değiştir Penceresi
    if (code === 'KeyF' || key === 'f') {
      e.preventDefault();
      e.stopPropagation();
      this.findBox.toggle(true);
      return true;
    }

    // Ctrl + P: İzole A4 Yazdırma
    if (code === 'KeyP' || key === 'p') {
      e.preventDefault();
      e.stopPropagation();
      this.print();
      return true;
    }

    // Ctrl + S: Kaydet Olayını Tetikle
    if (code === 'KeyS' || key === 's') {
      e.preventDefault();
      e.stopPropagation();
      const html = this.getData();
      this.fire('save', { html });
      this.showToast('💾 Belge başarıyla kaydedildi.');
      return true;
    }

    // Ctrl + Enter: Sayfa Sonu Ekle (Page Break)
    if (code === 'Enter' || code === 'NumpadEnter' || key === 'enter') {
      e.preventDefault();
      e.stopPropagation();
      this.execute('insertPageBreak');
      this.showToast('📄 Sayfa sonu (Page Break) eklendi.');
      return true;
    }

    return false;
  }

  /**
   * İmlecin bulunduğu noktaya doğrudan bölünemez boşluk veya metin ekler.
   */
  public insertDirectText(text: string): void {
    let inserted = false;
    try {
      inserted = document.execCommand('insertText', false, text);
    } catch (_) {
      inserted = false;
    }

    if (!inserted) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        const textNode = document.createTextNode(text);
        range.insertNode(textNode);
        range.setStartAfter(textNode);
        range.setEndAfter(textNode);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
    this.history.record(true);
    this.onContentChange();
  }

  /**
   * Editör üzerinde kullanıcıya şık ve hafif bir bildirim (Toast) gösterir.
   */
  public showToast(message: string, duration: number = 3000): void {
    let toast = this.container.querySelector<HTMLElement>('.rye-toast-notification');
    if (!toast) {
      toast = document.createElement('div');
      toast.className = 'rye-toast-notification';
      this.container.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('is-visible');

    const existingTimeout = (toast as any)._timeout;
    if (existingTimeout) clearTimeout(existingTimeout);

    (toast as any)._timeout = setTimeout(() => {
      toast?.classList.remove('is-visible');
    }, duration);
  }

  private getAllEditableNodes(): HTMLElement[] {
    const nodes: HTMLElement[] = [];
    this.editable.querySelectorAll<HTMLElement>(':scope > .rye-page').forEach((page) => {
      Array.from(page.children).forEach((child) => {
        if (!this.pagination.isLockedNode(child)) {
          nodes.push(child as HTMLElement);
        }
      });
    });
    return nodes;
  }

  private isCaretAtEdge(root: HTMLElement, range: Range, edge: 'start' | 'end'): boolean {
    try {
      const testRange = document.createRange();
      testRange.selectNodeContents(root);
      if (edge === 'start') {
        testRange.setEnd(range.startContainer, range.startOffset);
      } else {
        testRange.setStart(range.endContainer, range.endOffset);
      }
      return testRange.toString().replace(/[\u200B\uFEFF]/g, '') === '';
    } catch {
      return false;
    }
  }

  private scheduleUiSync(): void {
    if (this.uiSyncRafId !== null || typeof window === 'undefined') return;
    const raf = window.requestAnimationFrame || ((cb: FrameRequestCallback) => window.setTimeout(cb, 16));
    this.uiSyncRafId = raf(() => {
      this.uiSyncRafId = null;
      if (this.state === 'destroyed') return;
      this.toolbar?.updateState();
      this.statusBar?.update();
    });
  }

  private flushDataSync(): void {
    if (this.dataSyncTimer) {
      clearTimeout(this.dataSyncTimer);
      this.dataSyncTimer = null;
    }
    if (this.state === 'destroyed') return;
    const currentData = this.getData();
    if (this.targetElement instanceof HTMLTextAreaElement) {
      this.targetElement.value = currentData;
    }
    this.fire('change:data', currentData);
  }

  private getPageOfNode(node: Node | null): HTMLElement | null {
    if (!node) return null;
    const el = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement;
    return el?.closest<HTMLElement>('.rye-page') || null;
  }

  private needsCustomSelectionDelete(range: Range): boolean {
    if (range.collapsed) return false;
    if (range.commonAncestorContainer === this.editable) return true;
    if (
      (range.startContainer.nodeType === Node.ELEMENT_NODE && (range.startContainer as HTMLElement).classList.contains('rye-page')) ||
      (range.endContainer.nodeType === Node.ELEMENT_NODE && (range.endContainer as HTMLElement).classList.contains('rye-page'))
    ) {
      return true;
    }
    const startPage = this.getPageOfNode(range.startContainer);
    const endPage = this.getPageOfNode(range.endContainer);
    if (startPage && endPage && startPage !== endPage) return true;

    const lockedEls = this.editable.querySelectorAll('[data-rye-locked="true"], .rye-page-footer-badge');
    for (let i = 0; i < lockedEls.length; i++) {
      try {
        if (range.intersectsNode(lockedEls[i])) return true;
      } catch {}
    }
    return false;
  }

  private isMergeableTextBlock(el: HTMLElement): boolean {
    return ['P', 'DIV', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6'].includes(el.tagName);
  }

  private deleteEditableRange(range: Range): void {
    const allBlocks = this.getAllEditableNodes();
    if (allBlocks.length === 0) return;

    let startIdx = -1;
    let endIdx = -1;
    for (let i = 0; i < allBlocks.length; i++) {
      const blk = allBlocks[i];
      let hit = blk.contains(range.startContainer) || blk.contains(range.endContainer);
      if (!hit) {
        try {
          hit = range.intersectsNode(blk);
        } catch {}
      }
      if (hit) {
        if (startIdx === -1) startIdx = i;
        endIdx = i;
      }
    }

    if (startIdx === -1 || endIdx === -1) return;

    const sel = window.getSelection();

    if (startIdx === endIdx) {
      const blk = allBlocks[startIdx];
      try {
        const sub = document.createRange();
        if (blk.contains(range.startContainer)) {
          sub.setStart(range.startContainer, range.startOffset);
        } else {
          sub.setStart(blk, 0);
        }
        if (blk.contains(range.endContainer)) {
          sub.setEnd(range.endContainer, range.endOffset);
        } else {
          sub.setEnd(blk, blk.childNodes.length);
        }
        sub.deleteContents();
        if (!(blk.textContent || '') && !blk.querySelector('img, table, br')) {
          blk.innerHTML = '<br>';
          sub.setStart(blk, 0);
        }
        sub.collapse(true);
        sel?.removeAllRanges();
        sel?.addRange(sub);
      } catch {}
      return;
    }

    let startBlk = allBlocks[startIdx];
    const endBlk = allBlocks[endIdx];

    // 1. startBlk'un seçili son kısmını sil
    try {
      const rStart = document.createRange();
      if (startBlk.contains(range.startContainer)) {
        rStart.setStart(range.startContainer, range.startOffset);
      } else {
        rStart.setStart(startBlk, 0);
      }
      rStart.setEnd(startBlk, startBlk.childNodes.length);
      rStart.deleteContents();
    } catch {}

    // 2. endBlk'un seçili baş kısmını sil
    try {
      const rEnd = document.createRange();
      rEnd.setStart(endBlk, 0);
      if (endBlk.contains(range.endContainer)) {
        rEnd.setEnd(range.endContainer, range.endOffset);
      } else {
        rEnd.setEnd(endBlk, endBlk.childNodes.length);
      }
      rEnd.deleteContents();
    } catch {}

    // 3. Aradaki tüm düzenlenebilir blokları kaldır (.rye-page ve kilitli şablonlara dokunmadan!)
    for (let k = startIdx + 1; k < endIdx; k++) {
      allBlocks[k].remove();
    }

    if (!(startBlk.textContent || '') && !startBlk.querySelector('img, table')) {
      startBlk.innerHTML = '';
    }

    if (!this.isMergeableTextBlock(startBlk) && !(startBlk.textContent || '').trim() && !startBlk.querySelector('img')) {
      const replacement = document.createElement('p');
      startBlk.parentElement?.replaceChild(replacement, startBlk);
      startBlk = replacement;
    }

    const joinChildIndex = startBlk.childNodes.length;
    const endHasRemaining = Boolean((endBlk.textContent || '').length > 0 || endBlk.querySelector('img, table'));

    if (endHasRemaining && this.isMergeableTextBlock(startBlk) && this.isMergeableTextBlock(endBlk)) {
      while (endBlk.firstChild) {
        startBlk.appendChild(endBlk.firstChild);
      }
      endBlk.remove();
    } else if (!endHasRemaining) {
      endBlk.remove();
    }

    let caretOffset = Math.min(joinChildIndex, startBlk.childNodes.length);
    if (!(startBlk.textContent || '') && !startBlk.querySelector('img, table, br')) {
      startBlk.innerHTML = '<br>';
      caretOffset = 0;
    }

    if (sel && startBlk.isConnected) {
      try {
        const caretRange = document.createRange();
        caretRange.setStart(startBlk, caretOffset);
        caretRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(caretRange);
      } catch {}
    }
  }

  private sanitizeClipboardContainer(root: HTMLElement): void {
    root.querySelectorAll(
      'script, style, meta, link, title, head, noscript, iframe, object, embed, ' +
      '[data-rye-locked="true"], .rye-page-footer-badge, .rye-tpl-page-footer, .rye-tpl-page-header, .rye-tpl-top-block, .rye-tpl-bottom-block'
    ).forEach(el => el.remove());

    // .rye-page veya dış sayfa sarmalayıcılarını soy
    const unwrapSelector = '.rye-container, .rye-main-area, .rye-scroll-area, .rye-editable, .rye-page, body, html, main, section, article, header, footer, aside';
    let wrapper = root.querySelector<HTMLElement>(unwrapSelector);
    let guard = 0;
    while (wrapper && guard < 100) {
      guard++;
      const parent = wrapper.parentNode;
      if (!parent) break;
      while (wrapper.firstChild) {
        parent.insertBefore(wrapper.firstChild, wrapper);
      }
      parent.removeChild(wrapper);
      wrapper = root.querySelector<HTMLElement>(unwrapSelector);
    }

    // Bölünmüş paragrafları (data-rye-split-cont) orijinal tek paragrafına geri birleştir
    Array.from(root.children).forEach((child) => {
      const el = child as HTMLElement;
      if (el.getAttribute('data-rye-split-cont') === 'true') {
        const prev = el.previousElementSibling as HTMLElement | null;
        if (prev && this.isMergeableTextBlock(prev)) {
          while (el.firstChild) {
            prev.appendChild(el.firstChild);
          }
          el.remove();
          return;
        }
      }
    });

    // Düzeni/sayfalamayı bozabilecek sabit yükseklik, pozisyon ve sayfa kırma stillerini temizle
    const dangerousProps = [
      'position', 'top', 'left', 'right', 'bottom', 'z-index',
      'min-height', 'max-height', 'overflow', 'overflow-x', 'overflow-y',
      'page-break-before', 'page-break-after', 'break-before', 'break-after',
      'transform', 'column-count', 'columns', '--animation-duration',
      'letter-spacing', 'word-spacing'
    ];

    root.querySelectorAll<HTMLElement>('*').forEach((el) => {
      el.removeAttribute('id');
      el.removeAttribute('contenteditable');
      el.removeAttribute('data-rye-split-cont');
      el.removeAttribute('data-rye-split-space');
      el.removeAttribute('data-rye-split-src');
      el.removeAttribute('data-rye-split-id');
      el.removeAttribute('data-rye-split-of');
      el.removeAttribute('data-rye-split-table');
      el.removeAttribute('data-path-to-node');
      el.removeAttribute('data-index-in-node');

      if (el.classList.contains('rye-page')) {
        el.classList.remove('rye-page');
      }

      if (el.getAttribute('style')) {
        dangerousProps.forEach((prop) => el.style.removeProperty(prop));
        const tag = el.tagName;
        if (tag !== 'IMG' && tag !== 'TABLE' && tag !== 'TD' && tag !== 'TH' && tag !== 'COL') {
          el.style.removeProperty('width');
          el.style.removeProperty('min-width');
          el.style.removeProperty('max-width');
        }
        if (tag !== 'IMG' && tag !== 'TR' && tag !== 'TD' && tag !== 'TH') {
          el.style.removeProperty('height');
        }
        if (!el.getAttribute('style')?.trim()) {
          el.removeAttribute('style');
        }
      }
    });
  }

  private handleCopyOrCut(e: ClipboardEvent, isCut: boolean): void {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    if (!this.editable.contains(range.commonAncestorContainer)) return;

    const anchorEl = sel.anchorNode?.nodeType === Node.ELEMENT_NODE
      ? (sel.anchorNode as HTMLElement)
      : sel.anchorNode?.parentElement;
    if (anchorEl?.closest('[data-rye-ek-icerik-editable="true"]')) return;

    const touchesSplit = Boolean(
      (anchorEl?.closest('[data-rye-split-cont="true"], [data-rye-split-src="true"]')) ||
      this.needsCustomSelectionDelete(range)
    );
    if (!touchesSplit) {
      if (isCut) {
        setTimeout(() => {
          this.history.record(true);
          this.onContentChange(true);
        }, 0);
      }
      return;
    }

    if (!e.clipboardData) return;
    e.preventDefault();

    const temp = document.createElement('div');
    temp.appendChild(range.cloneContents());
    this.sanitizeClipboardContainer(temp);

    const htmlOut = temp.innerHTML.trim();
    const blockParts: string[] = [];
    if (temp.children.length > 0) {
      Array.from(temp.childNodes).forEach((n) => {
        const txt = (n.textContent || '');
        if (txt) blockParts.push(txt);
      });
    } else {
      blockParts.push(temp.textContent || '');
    }
    const plainOut = blockParts.join('\n');

    e.clipboardData.setData('text/html', htmlOut);
    e.clipboardData.setData('text/plain', plainOut);

    if (isCut && !this.isReadOnly) {
      if (this.needsCustomSelectionDelete(range)) {
        this.deleteEditableRange(range);
      } else {
        range.deleteContents();
      }
      this.history.record(true);
      this.onContentChange(true);
    }
  }

  private buildCleanPasteNodes(rawHtml: string, rawText: string): Node[] {
    if (rawHtml && rawHtml.trim()) {
      const parser = typeof DOMParser !== 'undefined' ? new DOMParser() : null;
      const doc = parser ? parser.parseFromString(rawHtml, 'text/html') : null;
      const holder = document.createElement('div');
      if (doc && doc.body) {
        holder.innerHTML = doc.body.innerHTML;
      } else {
        holder.innerHTML = rawHtml;
      }
      this.sanitizeClipboardContainer(holder);
      const nodes = Array.from(holder.childNodes).filter((n) => {
        if (n.nodeType === Node.COMMENT_NODE) return false;
        if (n.nodeType === Node.TEXT_NODE) {
          // Bloklar arası saf satır sonu girinti boşluklarını ele
          if (/^[\r\n]+$/.test(n.nodeValue || '')) return false;
        }
        return true;
      });
      if (nodes.length > 0) {
        return nodes;
      }
    }

    if (!rawText) return [];
    const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    if (lines.length === 1) {
      return [document.createTextNode(lines[0])];
    }
    return lines.map((line) => {
      const p = document.createElement('p');
      if (line.length === 0) {
        p.innerHTML = '<br>';
      } else {
        p.textContent = line;
      }
      return p;
    });
  }

  private handlePaste(e: ClipboardEvent): void {
    if (this.isReadOnly) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;

    const range = sel.getRangeAt(0);
    if (!this.editable.contains(range.commonAncestorContainer)) return;

    const anchorEl = sel.anchorNode?.nodeType === Node.ELEMENT_NODE
      ? (sel.anchorNode as HTMLElement)
      : sel.anchorNode?.parentElement;

    const ekEditable = anchorEl?.closest<HTMLElement>('[data-rye-ek-icerik-editable="true"]') || null;
    if (anchorEl?.closest('[data-rye-locked="true"]') && !ekEditable) {
      e.preventDefault();
      return;
    }

    const rawHtml = e.clipboardData?.getData('text/html') || '';
    const rawText = e.clipboardData?.getData('text/plain') || '';
    if (!rawHtml && !rawText) return;

    e.preventDefault();

    const pastedNodes = this.buildCleanPasteNodes(rawHtml, rawText);
    if (pastedNodes.length === 0) return;

    // Ek İçerik kutusu içine yapıştırma
    if (ekEditable) {
      if (!range.collapsed) {
        range.deleteContents();
      }
      const frag = document.createDocumentFragment();
      let lastInserted: Node | null = null;
      pastedNodes.forEach((n) => {
        lastInserted = n;
        frag.appendChild(n);
      });
      range.insertNode(frag);
      if (lastInserted && lastInserted.parentNode) {
        const afterR = document.createRange();
        afterR.setStartAfter(lastInserted);
        afterR.collapse(true);
        sel.removeAllRanges();
        sel.addRange(afterR);
      }
      ekEditable.setAttribute('data-rye-ek-dirty', '1');
      this.fire('ekIcerikChange', ekEditable.innerHTML);
      this.pagination.scheduleRepaginate();
      return;
    }

    // 1. Önce aktif seçimi sayfa yapısını bozmadan temizle
    if (!range.collapsed) {
      if (this.needsCustomSelectionDelete(range)) {
        this.deleteEditableRange(range);
      } else {
        range.deleteContents();
      }
    }

    this.pagination.ensurePageStructure();
    if (sel.rangeCount === 0) return;
    const caretRange = sel.getRangeAt(0);

    let curPage = this.getPageOfNode(caretRange.startContainer);
    if (!curPage) {
      curPage = this.editable.querySelector<HTMLElement>(':scope > .rye-page');
    }
    if (!curPage) return;

    // Tablo hücresi veya liste öğesi içindeyse doğrudan hücre/öğe içine ekle
    const startEl = caretRange.startContainer.nodeType === Node.ELEMENT_NODE
      ? (caretRange.startContainer as HTMLElement)
      : caretRange.startContainer.parentElement;
    const cellOrLi = startEl?.closest('td, th, li');
    if (cellOrLi && curPage.contains(cellOrLi)) {
      const frag = document.createDocumentFragment();
      let lastNode: Node | null = null;
      pastedNodes.forEach((n) => {
        lastNode = n;
        frag.appendChild(n);
      });
      caretRange.insertNode(frag);
      if (lastNode && lastNode.parentNode) {
        const r = document.createRange();
        r.setStartAfter(lastNode);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      }
      this.history.record(true);
      this.onContentChange(true);
      return;
    }

    // Mevcut sayfa-seviyesi düzenlenebilir bloğu bul
    let curBlock: HTMLElement | null = startEl || null;
    while (curBlock && curBlock.parentElement !== curPage && curBlock !== this.editable) {
      curBlock = curBlock.parentElement;
    }
    if (!curBlock || curBlock.parentElement !== curPage || this.pagination.isLockedNode(curBlock)) {
      const pageEditables = Array.from(curPage.children).filter(c => !this.pagination.isLockedNode(c)) as HTMLElement[];
      if (pageEditables.length > 0) {
        curBlock = pageEditables[0];
      } else {
        curBlock = document.createElement('p');
        curBlock.innerHTML = '<br>';
        const tail =
          curPage.querySelector(':scope > .rye-tpl-bottom-block') ||
          curPage.querySelector(':scope > .rye-tpl-page-footer') ||
          curPage.querySelector(':scope > .rye-page-footer-badge');
        if (tail) curPage.insertBefore(curBlock, tail);
        else curPage.appendChild(curBlock);
      }
      caretRange.setStart(curBlock, 0);
      caretRange.collapse(true);
    }

    const blockTagSet = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'UL', 'OL', 'TABLE', 'HR', 'PRE']);
    const hasBlockNode = pastedNodes.some(
      n => n.nodeType === Node.ELEMENT_NODE && blockTagSet.has((n as HTMLElement).tagName)
    );

    if (!hasBlockNode) {
      // Saf satır içi (inline) yapıştırma
      const onlyPlaceholderBr =
        curBlock.children.length === 1 &&
        curBlock.children[0].tagName === 'BR' &&
        !(curBlock.textContent || '');
      if (onlyPlaceholderBr) {
        curBlock.innerHTML = '';
        caretRange.setStart(curBlock, 0);
        caretRange.collapse(true);
      }

      const frag = document.createDocumentFragment();
      let lastNode: Node | null = null;
      pastedNodes.forEach((n) => {
        lastNode = n;
        frag.appendChild(n);
      });
      caretRange.insertNode(frag);

      if (lastNode && lastNode.parentNode) {
        const r = document.createRange();
        r.setStartAfter(lastNode);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      }
    } else {
      // Çoklu paragraf / blok yapıştırma: gevşek inline düğümleri <p> bloklarına normalize et
      const pastedBlocks: HTMLElement[] = [];
      let inlineBuffer: Node[] = [];
      const flushInlineBuffer = () => {
        if (inlineBuffer.length === 0) return;
        const hasVisible = inlineBuffer.some(
          n => n.nodeType === Node.ELEMENT_NODE || ((n.nodeValue || '').trim().length > 0)
        );
        if (hasVisible) {
          const p = document.createElement('p');
          inlineBuffer.forEach(n => p.appendChild(n));
          pastedBlocks.push(p);
        }
        inlineBuffer = [];
      };

      for (const n of pastedNodes) {
        if (n.nodeType === Node.ELEMENT_NODE && blockTagSet.has((n as HTMLElement).tagName)) {
          flushInlineBuffer();
          pastedBlocks.push(n as HTMLElement);
        } else {
          inlineBuffer.push(n);
        }
      }
      flushInlineBuffer();

      if (pastedBlocks.length > 0) {
        // curBlock'u imleç noktasından [önce | sonra] olarak ayır
        const afterRange = document.createRange();
        try {
          if (curBlock.contains(caretRange.startContainer)) {
            afterRange.setStart(caretRange.startContainer, caretRange.startOffset);
          } else {
            afterRange.setStart(curBlock, curBlock.childNodes.length);
          }
          afterRange.setEnd(curBlock, curBlock.childNodes.length);
        } catch {
          afterRange.selectNodeContents(curBlock);
          afterRange.collapse(false);
        }
        const afterFrag = afterRange.extractContents();
        const afterHasContent = Boolean(
          (afterFrag.textContent && afterFrag.textContent.length > 0) ||
          afterFrag.querySelector('img, table')
        );
        const beforeHasContent = Boolean(
          (curBlock.textContent && curBlock.textContent.length > 0) ||
          curBlock.querySelector('img, table')
        );

        let anchorBlock: HTMLElement = curBlock;
        const firstPasted = pastedBlocks[0];

        if (!beforeHasContent) {
          curPage.replaceChild(firstPasted, curBlock);
          anchorBlock = firstPasted;
        } else if (this.isMergeableTextBlock(curBlock) && this.isMergeableTextBlock(firstPasted)) {
          while (firstPasted.firstChild) {
            curBlock.appendChild(firstPasted.firstChild);
          }
          anchorBlock = curBlock;
        } else {
          curBlock.after(firstPasted);
          anchorBlock = firstPasted;
        }

        for (let k = 1; k < pastedBlocks.length; k++) {
          anchorBlock.after(pastedBlocks[k]);
          anchorBlock = pastedBlocks[k];
        }

        let caretChildIdx = anchorBlock.childNodes.length;

        if (afterHasContent) {
          if (this.isMergeableTextBlock(anchorBlock)) {
            anchorBlock.appendChild(afterFrag);
          } else {
            const tailP = this.isMergeableTextBlock(curBlock)
              ? (curBlock.cloneNode(false) as HTMLElement)
              : document.createElement('p');
            tailP.removeAttribute('id');
            tailP.appendChild(afterFrag);
            anchorBlock.after(tailP);
          }
        } else if (!(anchorBlock.textContent || '') && !anchorBlock.querySelector('img, table, br') && this.isMergeableTextBlock(anchorBlock)) {
          anchorBlock.innerHTML = '<br>';
          caretChildIdx = 0;
        }

        if (anchorBlock.isConnected) {
          try {
            const r = document.createRange();
            r.setStart(anchorBlock, Math.min(caretChildIdx, anchorBlock.childNodes.length));
            r.collapse(true);
            sel.removeAllRanges();
            sel.addRange(r);
          } catch {}
        }
      }
    }

    this.history.record(true);
    this.onContentChange(true);
  }

  private onContentChange(forceFullReflow: boolean = false): void {
    if (this.pagination) {
      if (forceFullReflow) {
        this.pagination.repaginate();
      } else {
        this.pagination.repaginateIfNeeded();
      }
    }

    const editableNodes = this.getAllEditableNodes();
    let hasAnyContent = false;
    for (let i = 0; i < editableNodes.length; i++) {
      const n = editableNodes[i];
      if ((n.textContent || '').trim().length > 0 || n.querySelector('img, table, hr')) {
        hasAnyContent = true;
        break;
      }
    }
    const isEmpty = this.editable.querySelector('.rye-page')
      ? !hasAnyContent
      : (this.editable.textContent || '').trim() === '';

    if (isEmpty) {
      this.editable.classList.add('is-empty');
    } else {
      this.editable.classList.remove('is-empty');
    }

    this.scheduleUiSync();
    this.fire('change', this);

    if (forceFullReflow) {
      this.flushDataSync();
    } else {
      if (this.dataSyncTimer) clearTimeout(this.dataSyncTimer);
      this.dataSyncTimer = setTimeout(() => {
        this.flushDataSync();
      }, 120);
    }
  }

  private toggleSourceMode(): void {
    this.isSourceMode = !this.isSourceMode;
    if (this.isSourceMode) {
      this.sourceTextarea.value = this.getData();
      this.container.classList.add('is-source-mode');
      this.sourceTextarea.focus();
    } else {
      this.setData(this.sourceTextarea.value);
      this.container.classList.remove('is-source-mode');
      this.editable.focus();
    }
  }

  // =========================================================================
  // CKEDITOR-COMPATIBLE PUBLIC API
  // =========================================================================

  static async create(target: string | HTMLElement, options: EditorConfig = {}): Promise<ResmiYaziEditor> {
    const el = typeof target === 'string' ? document.querySelector<HTMLElement>(target) : target;
    if (!el) {
      throw new Error(`[ResmiYaziEditor] Element bulunamadı: ${target}`);
    }
    const editor = new ResmiYaziEditor(el, options);
    return Promise.resolve(editor);
  }

  static createModal(options: ModalOptions): ModalLauncher {
    return new ModalLauncher(options);
  }

  getData(): string {
    return this.pagination ? this.pagination.getData() : this.editable.innerHTML;
  }

  setData(html: string): void {
    if (this.pagination) {
      this.pagination.setData(html);
    } else {
      this.editable.innerHTML = html;
    }
    this.history.clear();
    this.onContentChange(true);
  }

  getPagination(): PaginationManager {
    return this.pagination;
  }

  /**
   * Kapsayıcı görünür hale geldiğinde veya yeniden boyutlandırıldığında sayfalama ve araç çubuğunu yeniler.
   */
  public refreshLayout(): void {
    if (this.state === 'destroyed') return;
    this.pagination?.repaginate();
    this.toolbar?.updateState();
    this.statusBar?.update();
  }

  public isLockedTemplateActive(): boolean {
    const tpl = this.pagination?.getLockedTemplate();
    return Boolean(tpl && tpl.enabled);
  }

  public setLockedTemplate(spec: LockedTemplateSpec | null): void {
    this.pagination.setLockedTemplate(spec);
    const active = Boolean(spec && spec.enabled);
    this.toolbar?.setTemplateModeState(active, spec?.name);
    this.statusBar?.setTemplateStatus(
      active && spec ? spec.name : null,
      this.pagination.getPageCount(),
      this.pagination.isBottomOverflowed()
    );
    this.statusBar?.update();
  }

  public toggleLockedTemplate(forceEnabled?: boolean): boolean {
    const current = this.pagination.getLockedTemplate();
    if (current) {
      const nextEnabled = forceEnabled !== undefined ? forceEnabled : !current.enabled;
      this.setLockedTemplate({ ...current, enabled: nextEnabled });
      if (nextEnabled && typeof (this as any)._olguBridgeRefresh === 'function') {
        (this as any)._olguBridgeRefresh();
      }
      return nextEnabled;
    }

    if (forceEnabled === false) return false;

    if (typeof (this as any)._olguBridgeRefresh === 'function') {
      (this as any)._olguBridgeRefresh('GIDEN');
      return true;
    }

    const defaultSpec = buildLockedTemplateFromPreset('GIDEN', {
      Kurum: { KurumAdi: 'KEMALPAŞA BELEDİYESİ' },
      Belge: {
        YaziBasligi: 'Gönderen Müdürlük',
        Sayi: 'Taslak',
        KonuMetni: 'Resmi Yazı Önizleme',
        Muhatap: 'BAŞKANLIK MAKAMINA',
        ElektronikImzaliMi: true,
        EletronikImzaliMi: true
      },
      Birim: {
        Adres1: 'Mehmet Akif Ersoy Mahallesi İnönü Caddesi No:111',
        Adres2: 'Kemalpaşa/İzmir',
        TelefonNo1: '444 8877',
        FaksNo: '0232 8781031',
        EPosta: 'mudurluk@izmir-kemalpasa.bel.tr',
        InternetAdresi: 'www.izmir-kemalpasa.bel.tr'
      }
    });
    this.setLockedTemplate(defaultSpec);
    return true;
  }

  public setTemplatePreset(presetKey: string, data?: OlguTemplateData): void {
    const spec = buildLockedTemplateFromPreset(presetKey, data || {
      Kurum: { KurumAdi: 'KEMALPAŞA BELEDİYESİ' },
      Belge: {
        YaziBasligi: 'Gönderen Müdürlük',
        Sayi: 'Taslak',
        KonuMetni: 'Resmi Yazı Önizleme',
        Muhatap: presetKey === 'MUDURLUK_OLUR' ? 'MÜDÜRLÜK MAKAMINA' : 'BAŞKANLIK MAKAMINA',
        ElektronikImzaliMi: true,
        EletronikImzaliMi: true
      },
      Birim: {
        Adres1: 'Mehmet Akif Ersoy Mahallesi İnönü Caddesi No:111',
        Adres2: 'Kemalpaşa/İzmir',
        TelefonNo1: '444 8877',
        FaksNo: '0232 8781031',
        EPosta: 'mudurluk@izmir-kemalpasa.bel.tr',
        InternetAdresi: 'www.izmir-kemalpasa.bel.tr'
      }
    });
    this.setLockedTemplate(spec);
  }

  execute(command: string, value?: any): void {
    this.commands.execute(command, value);
    this.toolbar.updateState();
  }

  focus(): void {
    this.editable.focus();
  }

  enableReadOnlyMode(): void {
    this.isReadOnly = true;
    this.editable.contentEditable = 'false';
  }

  disableReadOnlyMode(): void {
    this.isReadOnly = false;
    this.editable.contentEditable = 'true';
  }

  /**
   * Gerçek zamanlı işbirliğini (Real-time collaboration) etkinleştirir.
   */
  enableCollaboration(config: CollaborationConfig = {}): CollaborationManager {
    if (!this.collaboration) {
      this.collaboration = new CollaborationManager(this, config);
      this.collaboration.setPresenceContainer(this.toolbar.getPresenceContainer());
    }
    return this.collaboration;
  }

  getCollaboration(): CollaborationManager | null {
    return this.collaboration;
  }

  /**
   * Word (.docx) olarak dışa aktarır.
   */
  exportWord(filename: string = 'resmi_yazi_belgesi.docx'): void {
    this.execute('exportWord', filename);
  }

  /**
   * PDF olarak dışa aktarır / yazdırır.
   */
  exportPdf(): void {
    this.execute('exportPdf');
  }

  /**
   * .docx, .doc, .html veya .txt dosyası seçtirerek editöre aktarır.
   */
  importFile(): void {
    this.execute('importFile');
  }

  destroy(): void {
    if (this.uiSyncRafId !== null && typeof window !== 'undefined' && window.cancelAnimationFrame) {
      window.cancelAnimationFrame(this.uiSyncRafId);
      this.uiSyncRafId = null;
    }
    this.flushDataSync();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.collaboration?.disconnect();
    this.removeAllListeners();
    if (this.targetElement instanceof HTMLTextAreaElement) {
      this.targetElement.style.display = '';
    }
    if (ResmiYaziEditor.lastActiveInstance === this) {
      ResmiYaziEditor.lastActiveInstance = null;
    }
    this.container.remove();
    this.state = 'destroyed';
    this.fire('destroy');
  }

  /**
   * Sayfa önizlemeleri (Thumbnails) yan panelini açar/kapatır.
   */
  toggleThumbnails(): void {
    this.isThumbnailsOpen = !this.isThumbnailsOpen;
    if (this.isThumbnailsOpen) {
      this.thumbnailsPanel.classList.add('is-open');
      this.updateThumbnails();
    } else {
      this.thumbnailsPanel.classList.remove('is-open');
    }
  }

  private updateThumbnails(): void {
    if (!this.thumbnailsPanel || !this.isThumbnailsOpen) return;
    this.thumbnailsPanel.innerHTML = '<div class="rye-thumbnails-header">Küçük Resimler</div>';
    const pages = this.editable.querySelectorAll<HTMLElement>('.rye-page');
    pages.forEach((page, index) => {
      const card = document.createElement('div');
      card.className = 'rye-thumbnail-card';
      const rawText = page.innerText || page.textContent || '';
      const textPreview = rawText.trim().substring(0, 50) || `Sayfa ${index + 1}`;
      card.innerHTML = `
        <div class="rye-thumb-page-num">Sayfa ${index + 1}</div>
        <div class="rye-thumb-preview">${textPreview}</div>
      `;
      card.addEventListener('click', () => {
        page.scrollIntoView({ behavior: 'smooth', block: 'start' });
        this.thumbnailsPanel.querySelectorAll('.rye-thumbnail-card').forEach(c => c.classList.remove('is-active'));
        card.classList.add('is-active');
      });
      this.thumbnailsPanel.appendChild(card);
    });
  }

  private focusHeader(): void {
    const page = this.editable.querySelector<HTMLElement>('.rye-page');
    if (!page) return;
    let headerEl = page.querySelector<HTMLElement>('.rye-page-header');
    if (!headerEl) {
      headerEl = document.createElement('div');
      headerEl.className = 'rye-page-header';
      headerEl.contentEditable = 'true';
      headerEl.setAttribute('data-placeholder', 'Üstbilgi buraya girilebilir...');
      page.insertBefore(headerEl, page.firstChild);
    }
    headerEl.focus();
    page.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  private focusFooter(): void {
    const pages = this.editable.querySelectorAll<HTMLElement>('.rye-page');
    const page = pages[pages.length - 1];
    if (!page) return;
    let footerEl = page.querySelector<HTMLElement>('.rye-page-footer');
    if (!footerEl) {
      footerEl = document.createElement('div');
      footerEl.className = 'rye-page-footer';
      footerEl.contentEditable = 'true';
      footerEl.setAttribute('data-placeholder', 'Altbilgi buraya girilebilir...');
      page.appendChild(footerEl);
    }
    footerEl.focus();
    page.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }

  private setZoom(zoom: string): void {
    this.currentZoom = zoom;
    if (zoom === 'width' || zoom === '100%') {
      this.editable.style.transform = 'scale(1)';
      this.editable.style.transformOrigin = 'top center';
    } else if (zoom === 'page') {
      this.editable.style.transform = 'scale(0.85)';
      this.editable.style.transformOrigin = 'top center';
    } else {
      const num = parseFloat(zoom.replace('%', '')) / 100;
      if (!isNaN(num)) {
        this.editable.style.transform = `scale(${num})`;
        this.editable.style.transformOrigin = 'top center';
      }
    }
  }

  print(): void {
    PrintManager.print(this);
  }
}
