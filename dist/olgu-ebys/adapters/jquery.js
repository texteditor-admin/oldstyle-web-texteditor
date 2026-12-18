/*! OldStyle Web Text Editor - Olgu EBYS jQuery Adapter Stub */
(function(root) {
  function attach($) {
    var jq = $ || root.jQuery || root.$;
    if (jq && root.OldStyleWebTextEditor && typeof root.OldStyleWebTextEditor.registerJQueryAdapter === 'function') {
      root.OldStyleWebTextEditor.registerJQueryAdapter(jq);
    }
    if (root.OldStyleWebTextEditor && typeof root.OldStyleWebTextEditor.initCKEditorShim === 'function') {
      root.OldStyleWebTextEditor.initCKEditorShim();
    }
    return jq;
  }
  if (typeof define === 'function' && define.amd) {
    try {
      define('ckeditor', ['jquery', 'ckeditor-core'], function($) {
        return attach($);
      });
    } catch (e) {
      attach(root.jQuery || root.$);
    }
  } else {
    attach(root.jQuery || root.$);
  }
})(typeof window !== 'undefined' ? window : this);
