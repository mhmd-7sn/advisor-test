/* RAFAAH - Certificate of Completion renderer (browser only).
 * Builds an A4-landscape certificate (1123 x 794 CSS px), renders it with html2canvas
 * at 2x and wraps the JPEG in a jsPDF A4 page. Exposes window.RafaahCertificate. */
(function () {
  'use strict';

  var W = 1123, H = 794;
  var ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function makeId(date) {
    var d = date || new Date();
    var bytes = new Uint8Array(6), out = '';
    (window.crypto || window.msCrypto).getRandomValues(bytes);
    for (var i = 0; i < 6; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
    return 'RFCP-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + out;
  }

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
                'September', 'October', 'November', 'December'];
  function formatDate(d) { return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear(); }

  function fileName(first, last) {
    function slug(x) {
      return String(x).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[\s.]+/g, '-')
        .replace(/[^A-Za-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'Student';
    }
    return 'RAFAAH-Certificate-' + slug(first) + '-' + slug(last) + '.pdf';
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function build(opts) {
    var cfg = window.RAFAAH_CONFIG || {};
    var root = el('div', 'cert');
    root.setAttribute('dir', 'ltr');
    root.setAttribute('lang', 'en');
    var band = el('div', 'cert__band');
    var goldline = el('div', 'cert__goldline');
    var inner = el('div', 'cert__inner');
    var frame = el('div', 'cert__frame');

    ['tl', 'tr', 'bl', 'br'].forEach(function (c) {
      var img = el('img', 'cert__corner cert__corner--' + c);
      img.src = 'assets/img/cert-corner.svg';
      img.alt = '';
      frame.appendChild(img);
    });

    var logo = el('img', 'cert__logo');
    logo.src = 'assets/img/rafaah-logo-512.png';
    logo.alt = 'RAFAAH';
    frame.appendChild(logo);

    frame.appendChild(el('div', 'cert__title', 'Certificate of Completion'));
    var orn = el('div', 'cert__ornament');
    orn.appendChild(el('span', 'cert__orn-line'));
    orn.appendChild(el('span', 'cert__orn-diamond'));
    orn.appendChild(el('span', 'cert__orn-line'));
    frame.appendChild(orn);

    frame.appendChild(el('div', 'cert__text cert__text--intro', 'This is to certify that'));
    var name = el('div', 'cert__name', opts.fullName);
    frame.appendChild(name);
    frame.appendChild(el('div', 'cert__name-rule'));
    frame.appendChild(el('div', 'cert__text', 'has successfully completed the'));
    frame.appendChild(el('div', 'cert__course', cfg.COURSE_NAME_EN || 'RAFAAH Financial Coach Program'));

    var foot = el('div', 'cert__foot');
    var dateCol = el('div', 'cert__col cert__col--date');
    dateCol.appendChild(el('div', 'cert__date', opts.dateText));
    dateCol.appendChild(el('div', 'cert__line'));
    dateCol.appendChild(el('div', 'cert__label', 'Date of Completion'));

    var seal = el('div', 'cert__seal');
    var sealInner = el('div', 'cert__seal-inner');
    sealInner.appendChild(el('div', 'cert__seal-top', 'RAFAAH'));
    sealInner.appendChild(el('div', 'cert__seal-mid', '✦'));
    sealInner.appendChild(el('div', 'cert__seal-bot', 'CERTIFIED'));
    seal.appendChild(sealInner);
    var sealCol = el('div', 'cert__col cert__col--seal');
    sealCol.appendChild(seal);

    var sigCol = el('div', 'cert__col');
    sigCol.appendChild(el('div', 'cert__signature', cfg.SIGNATORY_NAME || 'Mohammad Hassan'));
    sigCol.appendChild(el('div', 'cert__line'));
    sigCol.appendChild(el('div', 'cert__signer', cfg.SIGNATORY_NAME || 'Mohammad Hassan'));
    sigCol.appendChild(el('div', 'cert__label', cfg.SIGNATORY_TITLE || 'Training Director'));

    foot.appendChild(dateCol);
    foot.appendChild(sealCol);
    foot.appendChild(sigCol);
    frame.appendChild(foot);

    frame.appendChild(el('div', 'cert__id', 'Certificate ID: ' + opts.certificateId));

    inner.appendChild(frame);
    goldline.appendChild(inner);
    band.appendChild(goldline);
    root.appendChild(band);
    return { root: root, name: name };
  }

  /** Shrink the name until it fits on one line. */
  function fitName(nameEl) {
    var size = 60;
    nameEl.style.fontSize = size + 'px';
    while (nameEl.scrollWidth > nameEl.clientWidth + 1 && size > 30) {
      size -= 2;
      nameEl.style.fontSize = size + 'px';
    }
  }

  function waitImages(root) {
    var imgs = Array.prototype.slice.call(root.querySelectorAll('img'));
    return Promise.all(imgs.map(function (img) {
      if (img.complete && img.naturalWidth) return Promise.resolve();
      return new Promise(function (res) { img.onload = img.onerror = function () { res(); }; });
    }));
  }

  function waitFonts(text) {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    var sample = text + ' 0123456789 ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz';
    return Promise.all([
      document.fonts.load('400 24px "EB Garamond"', sample),
      document.fonts.load('500 60px "EB Garamond"', sample),
      document.fonts.load('600 34px "EB Garamond"', sample),
      document.fonts.load('italic 400 22px "EB Garamond"', sample),
      document.fonts.load('400 46px "Great Vibes"', sample)
    ]).then(function () { return document.fonts.ready; }).catch(function () {});
  }

  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).split(',')[1] || ''); };
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }

  /**
   * generate({firstName, lastName, certificateId, date}) ->
   *   Promise<{blob, base64, previewUrl, fileName, sizeBytes}>
   */
  function generate(opts) {
    if (!window.html2canvas || !window.jspdf) return Promise.reject(new Error('PDF libraries not loaded'));
    var date = opts.date || new Date();
    var fullName = (opts.firstName + ' ' + opts.lastName).replace(/\s+/g, ' ').trim();
    var host = document.getElementById('certHost') || document.body;
    var built = build({ fullName: fullName, dateText: formatDate(date), certificateId: opts.certificateId });
    host.innerHTML = '';
    host.appendChild(built.root);

    return waitFonts(fullName).then(function () { return waitImages(built.root); }).then(function () {
      fitName(built.name);
      return window.html2canvas(built.root, {
        scale: opts.scale || 2, backgroundColor: '#FDFCF8', useCORS: true, logging: false,
        width: W, height: H, windowWidth: 1440, windowHeight: 900, scrollX: 0, scrollY: 0,
        onclone: function (doc) {
          var h = doc.getElementById('certHost');
          if (h) { h.style.left = '0px'; h.style.top = '0px'; }
        }
      });
    }).then(function (canvas) {
      var jpeg = canvas.toDataURL('image/jpeg', 0.9);
      var JsPDF = window.jspdf.jsPDF;
      var pdf = new JsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
      pdf.setProperties({
        title: 'RAFAAH Certificate of Completion - ' + fullName,
        subject: (window.RAFAAH_CONFIG || {}).COURSE_NAME_EN || 'RAFAAH Financial Coach Program',
        author: 'RAFAAH', creator: 'RAFAAH Exam', keywords: opts.certificateId
      });
      pdf.addImage(jpeg, 'JPEG', 0, 0, 297, 210, undefined, 'FAST');
      // Invisible text layer so the name / ID are searchable and copyable in the PDF.
      try {
        pdf.setFontSize(10);
        pdf.text(fullName + ' - ' + opts.certificateId, 20, 205, { renderingMode: 'invisible' });
      } catch (e) { /* optional */ }
      var blob = pdf.output('blob');
      if (built.root.parentNode) built.root.parentNode.removeChild(built.root);
      return blobToBase64(blob).then(function (b64) {
        return {
          blob: blob, base64: b64, previewUrl: jpeg, sizeBytes: blob.size,
          fileName: fileName(opts.firstName, opts.lastName)
        };
      });
    });
  }

  window.RafaahCertificate = { generate: generate, makeId: makeId, formatDate: formatDate, fileName: fileName };
})();
