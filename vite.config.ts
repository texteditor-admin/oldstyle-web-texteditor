import { defineConfig } from 'vite';
import { resolve } from 'path';
import * as fs from 'fs';

export default defineConfig({
  build: {
    lib: {
      entry: resolve(__dirname, 'src/index.ts'),
      name: 'OldStyleWebTextEditor',
      fileName: (format) => `oldstyle-web-texteditor.${format}.js`,
      formats: ['umd', 'es', 'iife']
    },
    rollupOptions: {
      output: {
        exports: 'named',
        assetFileNames: (assetInfo) => {
          if (assetInfo.name && assetInfo.name.endsWith('.css')) {
            return 'oldstyle-web-texteditor.css';
          }
          return assetInfo.name || 'asset';
        }
      }
    },
    sourcemap: true
  },
  plugins: [
    {
      name: 'generate-legacy-aliases',
      closeBundle() {
        const distDir = resolve(__dirname, 'dist');
        const copyPairs = [
          ['oldstyle-web-texteditor.umd.js', 'resmi-yazi-editor.umd.js'],
          ['oldstyle-web-texteditor.es.js', 'resmi-yazi-editor.es.js'],
          ['oldstyle-web-texteditor.iife.js', 'resmi-yazi-editor.iife.js'],
          ['oldstyle-web-texteditor.css', 'resmi-yazi-editor.css'],
          ['oldstyle-web-texteditor.umd.js.map', 'resmi-yazi-editor.umd.js.map'],
          ['oldstyle-web-texteditor.es.js.map', 'resmi-yazi-editor.es.js.map']
        ];
        for (const [srcName, destName] of copyPairs) {
          const srcPath = resolve(distDir, srcName);
          const destPath = resolve(distDir, destName);
          if (fs.existsSync(srcPath)) {
            try {
              fs.copyFileSync(srcPath, destPath);
            } catch (err) {
              console.warn(`Could not copy ${srcName} to ${destName}:`, err);
            }
          }
        }

        // Olgu EBYS sıfır-kod drop-in paketi (dist/olgu-ebys/)
        const iifePath = resolve(distDir, 'oldstyle-web-texteditor.iife.js');
        const cssPath = resolve(distDir, 'oldstyle-web-texteditor.css');
        if (fs.existsSync(iifePath) && fs.existsSync(cssPath)) {
          const olguDir = resolve(distDir, 'olgu-ebys');
          const olguAdaptersDir = resolve(olguDir, 'adapters');
          fs.mkdirSync(olguAdaptersDir, { recursive: true });

          const cssText = fs.readFileSync(cssPath, 'utf8');
          const iifeRaw = fs.readFileSync(iifePath, 'utf8').replace(/\n\/\/# sourceMappingURL=.*$/m, '');

          const ckeditorJs =
            `/*! OldStyle Web Text Editor - Olgu EBYS Drop-in CKEditor 4 Replacement */\n` +
            `(function(root, doc) {\n` +
            `  if (doc && !doc.getElementById('oldstyle-web-texteditor-css')) {\n` +
            `    var style = doc.createElement('style');\n` +
            `    style.id = 'oldstyle-web-texteditor-css';\n` +
            `    style.type = 'text/css';\n` +
            `    style.textContent = ${JSON.stringify(cssText)};\n` +
            `    var targetHead = doc.head || doc.getElementsByTagName('head')[0] || doc.documentElement;\n` +
            `    if (targetHead) targetHead.appendChild(style);\n` +
            `  }\n` +
            `  root.__OLDSTYLE_SKIP_AMD_AUTO_DEFINE__ = true;\n` +
            `  (function(define) {\n${iifeRaw}\n  }).call(root, undefined);\n` +
            `})(typeof window !== 'undefined' ? window : this, typeof document !== 'undefined' ? document : null);\n` +
            `if (typeof define === 'function' && define.amd) {\n` +
            `  try {\n    define('ckeditor-core', [], function() { return window.CKEDITOR; });\n  } catch (e) {}\n` +
            `}\n` +
            `if (typeof console !== 'undefined' && console.info) {\n` +
            `  console.info('[OldStyle Web Text Editor] Olgu EBYS CKEditor 4 drop-in aktif.');\n` +
            `}\n`;

          const jqueryAdapterJs =
            `/*! OldStyle Web Text Editor - Olgu EBYS jQuery Adapter Stub */\n` +
            `(function(root) {\n` +
            `  function attach($) {\n` +
            `    var jq = $ || root.jQuery || root.$;\n` +
            `    if (jq && root.OldStyleWebTextEditor && typeof root.OldStyleWebTextEditor.registerJQueryAdapter === 'function') {\n` +
            `      root.OldStyleWebTextEditor.registerJQueryAdapter(jq);\n` +
            `    }\n` +
            `    if (root.OldStyleWebTextEditor && typeof root.OldStyleWebTextEditor.initCKEditorShim === 'function') {\n` +
            `      root.OldStyleWebTextEditor.initCKEditorShim();\n` +
            `    }\n` +
            `    return jq;\n` +
            `  }\n` +
            `  if (typeof define === 'function' && define.amd) {\n` +
            `    try {\n      define('ckeditor', ['jquery', 'ckeditor-core'], function($) {\n        return attach($);\n      });\n    } catch (e) {\n      attach(root.jQuery || root.$);\n    }\n` +
            `  } else {\n` +
            `    attach(root.jQuery || root.$);\n` +
            `  }\n` +
            `})(typeof window !== 'undefined' ? window : this);\n`;

          fs.writeFileSync(resolve(olguDir, 'ckeditor.js'), ckeditorJs, 'utf8');
          fs.writeFileSync(resolve(olguAdaptersDir, 'jquery.js'), jqueryAdapterJs, 'utf8');
        }
      }
    }
  ]
});
