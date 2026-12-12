/* RAFAAH Financial Coach Program - final exam front end.
 * Plain JS, no build step. No answers are stored here: grading happens in Google Apps Script.
 * Nothing is persisted (no localStorage/sessionStorage): a refresh restarts the exam. */
(function () {
  'use strict';

  var CFG = window.RAFAAH_CONFIG || {};
  var EXAM = window.RAFAAH_EXAM;
  var Q = EXAM.questions;
  var TOTAL = Q.length;
  var LABELS = EXAM.optionLabels;
  var TIME_LIMIT_MS = (CFG.TIME_LIMIT_MINUTES || 90) * 60000;
  var WARN_MS = (CFG.WARNING_MINUTES || 10) * 60000;
  var PASS = CFG.PASS_MARK || 70;
  var REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var NAME_RE = /^[A-Za-zÀ-ÖØ-öø-ſ][A-Za-zÀ-ÖØ-öø-ſ' .’-]*$/;
  var ARABIC_RE = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  var LEVELS = [
    { min: 0, name: 'انطلاقة' }, { min: 13, name: 'ثبات' }, { min: 25, name: 'تقدّم' },
    { min: 38, name: 'إتقان' }, { min: 50, name: 'اكتمال' }
  ];
  var MILESTONES = [
    { at: 13, title: 'أنجزت ربع الاختبار', text: 'بداية واثقة، واصل بنفس التركيز.' },
    { at: 25, title: 'منتصف الطريق', text: 'أجبت عن نصف الأسئلة، أحسنت!' },
    { at: 38, title: 'ثلاثة أرباع الاختبار', text: 'اقتربت من النهاية، استمر.' },
    { at: 50, title: 'أجبت عن جميع الأسئلة', text: 'راجع إجاباتك ثم سلّم الاختبار عندما تكون مستعدًا.' }
  ];

  var state = {
    phase: 'name',
    firstName: '', lastName: '', email: '',
    answers: new Array(TOTAL).fill(null),
    flags: {},
    current: 0,
    startedAt: 0, deadline: 0, submittedAt: 0,
    timerId: null, warned: {},
    milestones: {},
    level: 0,
    certificateId: '', certificate: null, certPromise: null,
    result: null,
    downloaded: false,
    submitting: false
  };

  // ------------------------------------------------------------------ helpers
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function md(s) { return esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>'); }
  function icon(id, cls) { return '<svg class="' + (cls || '') + '" aria-hidden="true"><use href="#' + id + '"/></svg>'; }
  // Blur-time validation is deferred so that error lines appearing (layout shift) cannot swallow
  // the click the user is making on the next control (e.g. the confirmation checkbox).
  function later(fn) { setTimeout(fn, 250); }
  function cleanName(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
  function answeredCount() { var c = 0; for (var i = 0; i < TOTAL; i++) if (state.answers[i] !== null) c++; return c; }
  function isConfigured() {
    var u = String(CFG.APPS_SCRIPT_URL || '');
    return /^https?:\/\//.test(u) || u.charAt(0) === '/';
  }

  // ------------------------------------------------------------------ screens
  var SCREENS = ['name', 'email', 'instructions', 'exam', 'submitting', 'error', 'timeout', 'results'];
  function show(name, opts) {
    state.phase = name;
    SCREENS.forEach(function (s) {
      var el = $('screen-' + s);
      if (el) el.hidden = s !== name;
    });
    document.body.className = 'phase-' + name;
    $('examBar').hidden = name !== 'exam';
    if (name !== 'exam') $('toasts').innerHTML = '';
    if (!(opts && opts.keepScroll)) window.scrollTo(0, 0);
    var focusTarget = document.querySelector('#screen-' + name + ' h1, #screen-' + name + ' h2');
    if (name !== 'exam' && focusTarget && !(opts && opts.noFocus)) {
      focusTarget.setAttribute('tabindex', '-1');
      focusTarget.focus({ preventScroll: true });
    }
  }

  // ------------------------------------------------------------------ toasts
  function toast(opts) {
    var wrap = $('toasts');
    var t = document.createElement('div');
    t.className = 'toast' + (opts.variant ? ' toast--' + opts.variant : '');
    t.innerHTML = '<span class="toast__icon">' + icon(opts.icon || 'i-star') + '</span><div><p class="toast__title">' +
      esc(opts.title) + '</p>' + (opts.text ? '<p class="toast__text">' + esc(opts.text) + '</p>' : '') + '</div>';
    wrap.appendChild(t);
    while (wrap.children.length > 2) wrap.removeChild(wrap.firstChild);
    setTimeout(function () {
      t.classList.add('is-leaving');
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 400);
    }, opts.duration || 3800);
  }

  function burst(small) {
    if (!window.confetti || REDUCED) return;
    window.confetti({
      particleCount: small ? 45 : 120, spread: small ? 60 : 90, startVelocity: small ? 28 : 45,
      origin: { x: 0.5, y: small ? 0.06 : 0.3 }, scalar: small ? 0.8 : 1,
      colors: ['#D8A649', '#EBCB80', '#A97C2F', '#003D27', '#FDFCF8'], disableForReducedMotion: true, zIndex: 70
    });
  }

  // ================================================================== 1. NAME
  function initName() {
    var f = $('firstName'), l = $('lastName'), prev = $('namePreview');
    function update() {
      var full = cleanName(f.value + ' ' + l.value);
      prev.textContent = full || 'Your Name';
      prev.dataset.empty = full ? 'false' : 'true';
      var both = cleanName(f.value) && cleanName(l.value);
      var lower = full === full.toLowerCase(), upper = full === full.toUpperCase();
      if (both && (lower || upper) && full.length > 2 && NAME_RE.test(cleanName(f.value)) && NAME_RE.test(cleanName(l.value))) {
        var tc = full.split(' ').map(function (w) {
          return w.split('-').map(function (p) { return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase(); }).join('-');
        }).join(' ');
        $('caseSuggestBtn').textContent = tc;
        $('caseSuggest').hidden = tc === full;
      } else {
        $('caseSuggest').hidden = true;
      }
      // a name change invalidates the confirmation
      $('nameConfirm').checked = false;
    }
    [f, l].forEach(function (inp) {
      inp.addEventListener('input', function () { if (inp.getAttribute('aria-invalid')) validateNameField(inp); update(); });
      inp.addEventListener('blur', function () { later(function () { if (inp.value) validateNameField(inp); }); });
    });
    $('caseSuggestBtn').addEventListener('click', function () {
      var parts = $('caseSuggestBtn').textContent.split(' ');
      var firstWords = cleanName(f.value).split(' ').length;
      f.value = parts.slice(0, firstWords).join(' ');
      l.value = parts.slice(firstWords).join(' ');
      update();
    });
    $('nameConfirm').addEventListener('change', function () { setCheckError('nameConfirm', ''); });

    $('nameForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var ok1 = validateNameField(f), ok2 = validateNameField(l);
      var ok3 = $('nameConfirm').checked;
      setCheckError('nameConfirm', ok3 ? '' : 'يُرجى تأكيد مراجعة تهجئة اسمك قبل المتابعة.');
      if (!ok1) { f.focus(); return; }
      if (!ok2) { l.focus(); return; }
      if (!ok3) { $('nameConfirm').focus(); return; }
      state.firstName = cleanName(f.value);
      state.lastName = cleanName(l.value);
      f.value = state.firstName; l.value = state.lastName;
      show('email');
    });
    update();
  }

  function validateNameField(inp) {
    var v = cleanName(inp.value), msg = '';
    if (!v) msg = 'هذا الحقل مطلوب.';
    else if (ARABIC_RE.test(v)) msg = 'اكتب الاسم بالأحرف الإنجليزية (A–Z)، لأن الشهادة باللغة الإنجليزية.';
    else if (!NAME_RE.test(v)) msg = "يُسمح بالأحرف الإنجليزية والمسافة والشرطة (-) والفاصلة العليا (') فقط.";
    else if (v.length > 40) msg = 'الاسم طويل جدًا (40 حرفًا كحد أقصى).';
    $(inp.id + 'Error').textContent = msg;
    if (msg) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid');
    return !msg;
  }

  function setCheckError(id, msg) {
    $(id + 'Error').textContent = msg;
    $(id).closest('.check').classList.toggle('is-invalid', !!msg);
  }

  // ================================================================== 2. EMAIL
  var TYPO_DOMAINS = {
    'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmal.com': 'gmail.com',
    'gmail.con': 'gmail.com', 'gnail.com': 'gmail.com', 'hotmial.com': 'hotmail.com', 'hotmai.com': 'hotmail.com', 'hotmail.co': 'hotmail.com',
    'hotmail.con': 'hotmail.com', 'yaho.com': 'yahoo.com', 'yahoo.co': 'yahoo.com', 'yahoo.con': 'yahoo.com', 'outlok.com': 'outlook.com',
    'outlook.co': 'outlook.com', 'outlook.con': 'outlook.com', 'iclod.com': 'icloud.com', 'icloud.co': 'icloud.com'
  };
  function initEmail() {
    var e1 = $('email'), e2 = $('emailConfirm');
    function norm(v) { return String(v || '').trim().toLowerCase(); }
    function echo() {
      var v = norm(e1.value);
      $('emailEcho').textContent = v || '—';
      var dom = v.split('@')[1];
      var fix = dom && TYPO_DOMAINS[dom];
      var hint = $('emailTypo');
      if (fix) { hint.hidden = false; hint.textContent = 'هل تقصد ' + v.split('@')[0] + '@' + fix + '؟ تحقّق من كتابة النطاق.'; }
      else hint.hidden = true;
      $('emailAck').checked = false;
    }
    e1.addEventListener('input', function () { echo(); if (e1.getAttribute('aria-invalid')) v1(); });
    e2.addEventListener('input', function () { if (e2.getAttribute('aria-invalid')) v2(); $('emailAck').checked = false; });
    e1.addEventListener('blur', function () { later(function () { if (e1.value) v1(); }); });
    e2.addEventListener('blur', function () { later(function () { if (e2.value) v2(); }); });
    $('emailAck').addEventListener('change', function () { setCheckError('emailAck', ''); });

    function v1() {
      var v = norm(e1.value), msg = '';
      if (!v) msg = 'البريد الإلكتروني مطلوب.';
      else if (!EMAIL_RE.test(v) || v.length > 254) msg = 'صيغة البريد الإلكتروني غير صحيحة. مثال: name@example.com';
      $('emailError').textContent = msg;
      if (msg) e1.setAttribute('aria-invalid', 'true'); else e1.removeAttribute('aria-invalid');
      return !msg;
    }
    function v2() {
      var msg = '';
      if (!norm(e2.value)) msg = 'يُرجى إعادة كتابة البريد الإلكتروني للتأكيد.';
      else if (norm(e2.value) !== norm(e1.value)) msg = 'البريدان غير متطابقين. تحقّق من الكتابة.';
      $('emailConfirmError').textContent = msg;
      if (msg) e2.setAttribute('aria-invalid', 'true'); else e2.removeAttribute('aria-invalid');
      return !msg;
    }
    $('emailForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var a = v1(), b = v2(), c = $('emailAck').checked;
      setCheckError('emailAck', c ? '' : 'يُرجى الإقرار بصحة البريد الإلكتروني قبل المتابعة.');
      if (!a) { e1.focus(); return; }
      if (!b) { e2.focus(); return; }
      if (!c) { $('emailAck').focus(); return; }
      state.email = norm(e1.value);
      $('whoName').textContent = state.firstName + ' ' + state.lastName;
      $('whoEmail').textContent = state.email;
      show('instructions');
    });
  }

  // ================================================================== 3. INSTRUCTIONS
  function initInstructions() {
    $('instAgree').addEventListener('change', function () { setCheckError('instAgree', ''); });
    $('instForm').addEventListener('submit', function (e) {
      e.preventDefault();
      if (!isConfigured()) { $('configWarning').hidden = false; window.scrollTo(0, 0); return; }
      if (!$('instAgree').checked) {
        setCheckError('instAgree', 'يجب الموافقة على التعليمات والتعهّد بعدم استخدام الذكاء الاصطناعي لبدء الاختبار.');
        $('instAgree').focus();
        return;
      }
      startExam();
    });
    document.querySelectorAll('[data-go]').forEach(function (b) {
      b.addEventListener('click', function () { show(b.getAttribute('data-go')); });
    });
  }

  // ================================================================== 4. EXAM
  function startExam() {
    state.startedAt = Date.now();
    state.deadline = state.startedAt + TIME_LIMIT_MS;
    state.current = 0;
    $('totalCount').textContent = TOTAL;
    show('exam');
    renderQuestion(0, null);
    updateProgress(false);
    tick();
    state.timerId = setInterval(tick, 1000);
    window.addEventListener('beforeunload', onBeforeUnload);
    toast({ title: 'بدأ الاختبار، بالتوفيق!', text: 'لديك ' + (TIME_LIMIT_MS / 60000) + ' دقيقة للإجابة عن ' + TOTAL + ' سؤالًا.', icon: 'i-clock', variant: 'plain' });
  }

  function onBeforeUnload(e) {
    var p = state.phase;
    var needWarn = p === 'exam' || p === 'submitting' || p === 'error' ||
      (p === 'results' && state.result && state.result.passed && !state.result.emailSent && !state.downloaded);
    if (!needWarn) return undefined;
    e.preventDefault();
    e.returnValue = 'سيتم فقدان تقدمك في الاختبار.';
    return e.returnValue;
  }

  function fmt(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    var m = Math.floor(s / 60), r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }

  function tick() {
    var left = state.deadline - Date.now();
    $('timerText').textContent = fmt(left);
    var mins = Math.ceil(left / 60000);
    $('timer').setAttribute('aria-label', 'الوقت المتبقي: ' + mins + ' دقيقة');
    $('timer').classList.toggle('is-warning', left <= WARN_MS);
    [[WARN_MS, 'تبقّى ' + (WARN_MS / 60000) + ' دقائق', 'راجع إجاباتك المتبقية وسلّم قبل انتهاء الوقت.'],
     [5 * 60000, 'تبقّى 5 دقائق', 'تأكد من الإجابة عن جميع الأسئلة ثم سلّم.'],
     [60000, 'تبقّت دقيقة واحدة', 'سلّم الآن إذا أجبت عن جميع الأسئلة.']].forEach(function (w) {
      if (left <= w[0] && left > 0 && !state.warned[w[0]]) {
        state.warned[w[0]] = true;
        toast({ title: w[1], text: w[2], icon: 'i-clock', variant: 'warn', duration: 5000 });
      }
    });
    if (left <= 0) timeout();
  }

  function stopTimer() { if (state.timerId) { clearInterval(state.timerId); state.timerId = null; } }

  function timeout() {
    stopTimer();
    closeAllDialogs();
    window.removeEventListener('beforeunload', onBeforeUnload);
    state.answers = new Array(TOTAL).fill(null);
    show('timeout');
  }

  function restartAll() {
    window.removeEventListener('beforeunload', onBeforeUnload);
    // a fresh page load guarantees nothing from the previous attempt survives
    window.location.replace(window.location.pathname + window.location.search);
  }

  function caseStartIndex(caseKey) {
    for (var i = 0; i < TOTAL; i++) if (Q[i]['case'] === caseKey) return i;
    return -1;
  }

  function renderQuestion(i, dir) {
    state.current = i;
    var q = Q[i];
    var card = $('qCard');
    var html = '';
    html += '<div class="q-meta"><span class="q-num">السؤال <b dir="ltr">' + q.n + '</b> من ' + TOTAL + '</span>';
    html += '<span class="q-tag">' + esc(q.module.replace(/^\d+\s*/, '')) + '</span>';
    html += '<button type="button" class="flag-btn" id="flagBtn" aria-pressed="' + (!!state.flags[i]) + '">' + icon('i-flag') +
      '<span>' + (state.flags[i] ? 'مُعلَّم للمراجعة' : 'علّم للمراجعة') + '</span></button></div>';

    if (q['case']) {
      var c = EXAM.cases[q['case']];
      var open = caseStartIndex(q['case']) === i;
      html += '<details class="case-panel"' + (open ? ' open' : '') + '><summary>' + icon('i-case', 'ico') +
        '<span>تفاصيل الحالة: ' + esc(c.title.replace(/\s*\(.*\)\s*$/, '').replace(/^.*?:\s*/, '')) + '</span>' +
        '<span class="hint">' + (open ? '' : 'اضغط للعرض') + '</span>' + icon('i-chev-right', 'chev') + '</summary>' +
        '<div class="case-panel__body"><p>' + md(c.intro) + '</p><ul>' +
        c.facts.map(function (f) { return '<li>' + md(f) + '</li>'; }).join('') + '</ul></div></details>';
    }

    html += '<h2 class="q-text no-select" id="qText" tabindex="-1">' + esc(q.q) + '</h2>';
    html += '<div class="options no-select" role="radiogroup" aria-labelledby="qText">';
    q.options.forEach(function (opt, k) {
      var id = 'q' + i + 'o' + k;
      html += '<label class="option" for="' + id + '"><input type="radio" name="q' + i + '" id="' + id + '" value="' + k + '"' +
        (state.answers[i] === k ? ' checked' : '') + '>' +
        '<span class="option__card"><span class="option__letter" aria-hidden="true">' + LABELS[k] + '</span>' +
        '<span class="option__text">' + esc(opt) + '</span><span class="option__tick" aria-hidden="true">' + icon('i-check') + '</span></span></label>';
    });
    html += '</div>';
    card.innerHTML = html;

    card.classList.remove('anim-next', 'anim-prev');
    if (dir && !REDUCED) { void card.offsetWidth; card.classList.add(dir === 'next' ? 'anim-next' : 'anim-prev'); }

    card.querySelectorAll('input[type=radio]').forEach(function (r) {
      r.addEventListener('change', function () { choose(i, Number(r.value), r.closest('.option')); });
    });
    $('flagBtn').addEventListener('click', function () {
      state.flags[i] = !state.flags[i];
      this.setAttribute('aria-pressed', String(state.flags[i]));
      this.querySelector('span').textContent = state.flags[i] ? 'مُعلَّم للمراجعة' : 'علّم للمراجعة';
      renderNavGrid();
    });

    $('prevBtn').disabled = i === 0;
    var nb = $('nextBtn');
    if (i === TOTAL - 1) { nb.innerHTML = 'مراجعة وتسليم' + icon('i-send'); }
    else { nb.innerHTML = 'التالي' + icon('i-chev-left'); }
    nb.classList.remove('is-pulse');
    renderNavGrid();
  }

  function choose(i, k, optEl) {
    var wasNew = state.answers[i] === null;
    state.answers[i] = k;
    if (optEl && !REDUCED) {
      optEl.classList.remove('just-picked'); void optEl.offsetWidth; optEl.classList.add('just-picked');
    }
    if (wasNew) {
      updateProgress(true);
      var nb = $('nextBtn');
      nb.classList.remove('is-pulse'); void nb.offsetWidth; nb.classList.add('is-pulse');
    }
    renderNavGrid();
  }

  function updateProgress(celebrate) {
    var n = answeredCount();
    $('answeredCount').textContent = n;
    $('navAnswered').textContent = n;
    $('progressFill').style.width = (n / TOTAL * 100) + '%';
    $('progress').setAttribute('aria-valuenow', String(n));
    $('progress').setAttribute('aria-valuetext', n + ' من ' + TOTAL);

    var lvl = 0;
    LEVELS.forEach(function (L, idx) { if (n >= L.min) lvl = idx; });
    $('levelText').textContent = 'المستوى ' + (lvl + 1) + ' · ' + LEVELS[lvl].name;
    $('levelBadge').setAttribute('title', 'المستوى ' + (lvl + 1) + ': ' + LEVELS[lvl].name);
    var num = $('levelBadge').querySelector('.lvl-num');
    if (!num) { num = document.createElement('span'); num.className = 'lvl-num'; $('levelBadge').appendChild(num); }
    num.textContent = String(lvl + 1);
    if (celebrate && lvl > state.level) {
      var b = $('levelBadge'); b.classList.remove('is-pop'); void b.offsetWidth; b.classList.add('is-pop');
    }
    state.level = lvl;

    if (!celebrate) return;
    MILESTONES.forEach(function (m) {
      if (n >= m.at && !state.milestones[m.at]) {
        state.milestones[m.at] = true;
        toast({ title: m.title, text: m.text, icon: 'i-star' });
        burst(true);
      }
    });
  }

  function go(delta) {
    var to = state.current + delta;
    if (to < 0) return;
    if (to >= TOTAL) { openSubmit(); return; }
    renderQuestion(to, delta > 0 ? 'next' : 'prev');
    focusQuestion();
  }

  function goTo(i) {
    if (i === state.current) return;
    renderQuestion(i, i > state.current ? 'next' : 'prev');
    focusQuestion();
  }

  function focusQuestion() {
    var t = $('qText');
    if (t) t.focus({ preventScroll: true });
    var card = $('qCard');
    var top = card.getBoundingClientRect().top + window.pageYOffset - (document.querySelector('.exam-bar').offsetHeight + 12);
    if (window.pageYOffset > top) window.scrollTo({ top: top, behavior: REDUCED ? 'auto' : 'smooth' });
  }

  // ------------------------------------------------------------------ navigator
  function renderNavGrid() {
    var grid = $('navGrid');
    var html = '', lastCase = undefined;
    for (var i = 0; i < TOTAL; i++) {
      var q = Q[i];
      if (q['case'] !== lastCase) {
        if (q['case']) html += '<div class="nav-sec">' + icon('i-case') + esc(EXAM.cases[q['case']].title.replace(/\s*\(.*\)\s*$/, '')) + '</div>';
        else if (i > 0) html += '<div class="nav-sec">أسئلة عامة</div>';
        lastCase = q['case'];
      }
      var cls = 'nav-cell' + (state.answers[i] !== null ? ' is-answered' : '') + (state.flags[i] ? ' is-flagged' : '') +
        (i === state.current ? ' is-current' : '');
      var label = 'السؤال ' + (i + 1) + (state.answers[i] !== null ? '، مُجاب' : '، غير مُجاب') + (state.flags[i] ? '، مُعلَّم للمراجعة' : '');
      html += '<button type="button" role="listitem" class="' + cls + '" data-q="' + i + '" aria-label="' + label + '"' +
        (i === state.current ? ' aria-current="true"' : '') + '>' + (i + 1) + '</button>';
    }
    grid.innerHTML = html;
  }

  function initNavigator() {
    var dlg = $('navigator');
    $('openNavigator').addEventListener('click', function () { renderNavGrid(); openDialog(dlg); });
    $('navGrid').addEventListener('click', function (e) {
      var b = e.target.closest('[data-q]');
      if (!b) return;
      dlg.close();
      goTo(Number(b.getAttribute('data-q')));
    });
    $('navSubmitBtn').addEventListener('click', function () { dlg.close(); openSubmit(); });
  }

  function openDialog(d) {
    if (typeof d.showModal === 'function') { if (!d.open) d.showModal(); }
    else d.setAttribute('open', '');
  }
  function closeAllDialogs() { document.querySelectorAll('dialog[open]').forEach(function (d) { d.close ? d.close() : d.removeAttribute('open'); }); }

  function initDialogs() {
    document.querySelectorAll('dialog').forEach(function (d) {
      d.addEventListener('click', function (e) {
        if (e.target === d) d.close(); // backdrop click
        if (e.target.closest('[data-close]')) d.close();
      });
    });
  }

  // ------------------------------------------------------------------ submit
  function openSubmit() {
    var missing = [];
    for (var i = 0; i < TOTAL; i++) if (state.answers[i] === null) missing.push(i);
    if (missing.length) {
      $('missText').innerHTML = 'بقي <b>' + missing.length + '</b> ' + (missing.length === 1 ? 'سؤال' : (missing.length <= 10 ? 'أسئلة' : 'سؤالًا')) +
        ' دون إجابة. يجب الإجابة عن جميع الأسئلة قبل التسليم. اضغط على رقم السؤال للانتقال إليه:';
      $('missChips').innerHTML = missing.map(function (m) {
        return '<button type="button" data-q="' + m + '" aria-label="الانتقال إلى السؤال ' + (m + 1) + '">' + (m + 1) + '</button>';
      }).join('');
      openDialog($('missingModal'));
      return;
    }
    var flagged = Object.keys(state.flags).filter(function (k) { return state.flags[k]; }).map(function (k) { return Number(k) + 1; });
    var fn = $('confFlagNote');
    if (flagged.length) { fn.hidden = false; fn.textContent = 'لديك أسئلة مُعلَّمة للمراجعة: ' + flagged.sort(function (a, b) { return a - b; }).join('، ') + '.'; }
    else fn.hidden = true;
    $('confEmail').textContent = state.email;
    openDialog($('confirmModal'));
  }

  function initSubmit() {
    $('submitOpenBtn').addEventListener('click', openSubmit);
    $('missChips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-q]');
      if (!b) return;
      $('missingModal').close();
      goTo(Number(b.getAttribute('data-q')));
    });
    $('confirmSubmitBtn').addEventListener('click', function () {
      $('confirmModal').close();
      submitExam();
    });
    $('retryBtn').addEventListener('click', function () {
      if (state.submitting) return;
      show('submitting', { noFocus: true });
      setSubStep(1);
      ensureCertificate().then(function () { sendToServer(); });
    });
    $('restartBtn').addEventListener('click', restartAll);
  }

  function setSubStep(n) {
    document.querySelectorAll('#subSteps li').forEach(function (li) {
      var s = Number(li.getAttribute('data-step'));
      li.className = s < n ? 'is-done' : (s === n ? 'is-active' : '');
    });
  }

  // The certificate is drawn in the browser (html2canvas + jsPDF). Phones (especially iPhone Safari)
  // can fail or stall on a large canvas, so try a few times at decreasing resolution, each with a
  // time limit, and remember what went wrong so the grader can log it.
  var CERT_ATTEMPTS = [2, 1.5, 1];
  var CERT_ATTEMPT_MS = 25000;

  function withTimeout(promise, ms) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error('timed out after ' + Math.round(ms / 1000) + 's')); }, ms);
      promise.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
    });
  }

  function ensureCertificate() {
    if (state.certificate) return Promise.resolve(state.certificate);
    if (!state.certPromise) {
      var now = new Date(state.submittedAt || Date.now());
      if (!state.certificateId) state.certificateId = window.RafaahCertificate ? window.RafaahCertificate.makeId(now) : '';
      if (!state.certErrors) state.certErrors = [];
      var attempt = function (i) {
        if (!window.RafaahCertificate) return Promise.reject(new Error('certificate module missing'));
        var scale = CERT_ATTEMPTS[i];
        return withTimeout(window.RafaahCertificate.generate({
          firstName: state.firstName, lastName: state.lastName, certificateId: state.certificateId, date: now, scale: scale
        }), CERT_ATTEMPT_MS).then(function (c) {
          if (!c || !c.base64 || c.base64.indexOf('JVBER') !== 0) throw new Error('empty PDF');
          c.scale = scale;
          return c;
        }).catch(function (err) {
          state.certErrors.push('x' + scale + ': ' + ((err && err.message) || String(err)).slice(0, 80));
          if (i + 1 < CERT_ATTEMPTS.length) return attempt(i + 1);
          throw err;
        });
      };
      state.certPromise = attempt(0)
        .then(function (c) { state.certificate = c; return c; })
        .catch(function (err) { console.warn('Certificate generation failed', err); state.certPromise = null; return null; });
    }
    return state.certPromise;
  }

  function submitExam() {
    if (state.submitting) return;
    if (state.deadline && Date.now() > state.deadline) { timeout(); return; }
    stopTimer();
    state.submittedAt = Date.now();
    show('submitting');
    setSubStep(1);
    ensureCertificate().then(function () { sendToServer(); });
  }

  function fallbackCertificateId() {
    var d = new Date(state.submittedAt), p = function (n) { return (n < 10 ? '0' : '') + n; };
    var a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
    for (var i = 0; i < 6; i++) s += a[Math.floor(Math.random() * a.length)];
    return 'RFCP-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + s;
  }

  function sendToServer() {
    if (state.submitting) return;
    state.submitting = true;
    show('submitting', { noFocus: true });
    setSubStep(2);
    if (!state.certificateId) state.certificateId = fallbackCertificateId();
    var payload = {
      firstName: state.firstName, lastName: state.lastName, email: state.email,
      answers: state.answers.slice(), startedAt: state.startedAt, submittedAt: state.submittedAt,
      certificateId: state.certificateId,
      certificatePdfBase64: state.certificate ? state.certificate.base64 : '',
      client: {
        certError: (state.certErrors || []).join(' | ').slice(0, 300),
        ua: String(navigator.userAgent || '').slice(0, 220),
        certBytes: state.certificate ? state.certificate.sizeBytes : 0
      }
    };
    var ctrl = window.AbortController ? new AbortController() : null;
    var to = setTimeout(function () { if (ctrl) ctrl.abort(); }, (CFG.REQUEST_TIMEOUT_SECONDS || 90) * 1000);
    var stepTimer = setTimeout(function () { setSubStep(3); }, 1500);

    fetch(CFG.APPS_SCRIPT_URL, {
      method: 'POST', redirect: 'follow', cache: 'no-store',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload), signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (data) {
      clearTimeout(to); clearTimeout(stepTimer);
      state.submitting = false;
      if (data && data.ok && typeof data.score === 'number' && Array.isArray(data.review)) {
        setSubStep(4);
        setTimeout(function () { showResults(data); }, 350);
      } else if (data && typeof data.score === 'number' && Array.isArray(data.review)) {
        // graded but flagged not ok: still show the result
        data.emailSent = false;
        showResults(data);
      } else if (data && data.error === 'time_exceeded') {
        $('toMessage').textContent = data.message || $('toMessage').textContent;
        window.removeEventListener('beforeunload', onBeforeUnload);
        show('timeout');
      } else {
        showError((data && data.message) || 'حدث خطأ أثناء التصحيح.');
      }
    }).catch(function (err) {
      clearTimeout(to); clearTimeout(stepTimer);
      state.submitting = false;
      console.warn('Submit failed', err);
      showError(err && err.name === 'AbortError'
        ? 'استغرق الاتصال وقتًا أطول من المتوقع.'
        : 'يبدو أن هناك مشكلة في الاتصال بالإنترنت أو بخدمة التصحيح.');
    });
  }

  function showError(msg) {
    $('errMessage').textContent = msg;
    show('error');
  }

  // ================================================================== 5. RESULTS
  function showResults(data) {
    state.result = data;
    var passed = !!data.passed;
    var hero = $('resultHero');
    hero.className = 'result-hero ' + (passed ? 'is-pass' : 'is-fail');
    var correct = data.correctCount, wrong = TOTAL - correct;
    var mins = Math.max(1, Math.round((state.submittedAt - state.startedAt) / 60000));

    if (passed) {
      $('resEyebrow').textContent = 'CONGRATULATIONS';
      $('resTitle').innerHTML = 'مبارك يا <bdi dir="ltr">' + esc(state.firstName) + '</bdi>! لقد اجتزت الاختبار';
      $('resLead').innerHTML = 'أتممت <b>برنامج رفاهـ للمستشار المالي</b> بنجاح. شهادتك جاهزة أدناه، فخورون بك!';
    } else {
      $('resEyebrow').textContent = 'KEEP GOING';
      var gap = PASS - data.score;
      $('resTitle').innerHTML = 'حظًا أوفر هذه المرة يا <bdi dir="ltr">' + esc(state.firstName) + '</bdi>';
      $('resLead').innerHTML = 'لم تصل إلى درجة النجاح (' + PASS + ')' + (gap > 0 && gap <= 10 ? '، وكنت على بُعد <b>' + gap + '</b> درجات فقط' : '') +
        '. كل محاولة تقرّبك من الهدف: راجع الإجابات والتوضيحات أدناه بهدوء، ثم أعد المحاولة لاحقًا. نحن واثقون من قدرتك.';
    }
    $('resStats').innerHTML =
      '<li>صحيحة: <b>' + correct + '</b></li><li>خاطئة: <b>' + wrong + '</b></li>' +
      '<li>درجة النجاح: <b>' + PASS + '</b></li><li>المدة: <b>' + mins + '</b> دقيقة</li>';

    // email status
    var es = $('emailStatus');
    if (data.emailSent) {
      es.className = 'email-status';
      es.innerHTML = icon('i-mail') + '<p>' + (passed
        ? (data.certificateAttached === false
          ? 'أرسلنا النتيجة ومراجعة الإجابات إلى <bdi dir="ltr">' + esc(state.email) + '</bdi> مع نسخة إلى رفاهـ، لكن <b>لم نتمكن من إرفاق الشهادة</b> بها. استخدم زر «أرسل الشهادة إلى بريدي» في قسم الشهادة أدناه، أو حمّلها مباشرة.'
          : 'أرسلنا النتيجة ومراجعة الإجابات <b>وشهادتك (PDF)</b> إلى <bdi dir="ltr">' + esc(state.email) + '</bdi> مع نسخة إلى رفاهـ.')
        : 'أرسلنا نتيجتك ومراجعة كاملة للإجابات إلى <bdi dir="ltr">' + esc(state.email) + '</bdi> مع نسخة إلى رفاهـ.') +
        '</p>';
      var sp = $('spamAlert');
      if (sp) sp.remove();
      es.insertAdjacentHTML('afterend',
        '<div class="spam-alert" id="spamAlert" role="note">' + icon('i-alert') +
        '<div><p class="spam-alert__title">مهم: تحقّق من مجلد الرسائل غير المرغوب فيها (Spam / Junk)</p>' +
        '<p>قد تصل رسالة رفاهـ' + (passed ? ' وشهادتك' : '') + ' إلى مجلد <b>Spam</b> أو <b>Junk</b> بدلًا من صندوق الوارد. ' +
        'إن لم تجدها في صندوق الوارد خلال دقائق، افتح مجلد الرسائل غير المرغوب فيها، ثم اضغط <b>«ليست رسالة غير مرغوب فيها» (Not spam)</b> لنقلها إلى صندوق الوارد.</p></div></div>');
      if (passed && data.certificateAttached === false) {
        es.innerHTML += '';
      }
    } else {
      es.className = 'email-status is-error';
      es.innerHTML = icon('i-alert') + '<p><b>تعذّر إرسال البريد الإلكتروني.</b> نتيجتك أدناه صحيحة' +
        (passed ? '، ويمكنك تحميل شهادتك الآن' : '') + '. يُرجى التواصل مع رفاهـ على <a href="mailto:' + esc(CFG.CONTACT_EMAIL || 'mhmd@rafaah.ai') +
        '" dir="ltr">' + esc(CFG.CONTACT_EMAIL || 'mhmd@rafaah.ai') + '</a>' + (state.certificateId ? ' مع ذكر رقم الشهادة <bdi dir="ltr">' + esc(state.certificateId) + '</bdi>' : '') + '.</p>';
    }

    // certificate
    var panel = $('certPanel');
    panel.hidden = !passed;
    if (passed) renderCertificatePanel();

    renderReview(data.review, 'all');
    show('results');
    animateScore(data.score, passed);
    if (passed) celebrate();
  }

  function renderCertificatePanel() {
    var prev = $('certPreview');
    var btn = $('downloadCertBtn');
    if (state.certificate) {
      prev.innerHTML = '<img src="' + state.certificate.previewUrl + '" alt="شهادة إتمام برنامج رفاهـ للمستشار المالي باسم ' + esc(state.firstName + ' ' + state.lastName) + '">';
      prev.classList.add('is-reveal');
      btn.disabled = false;
      renderResendCertificate();
    } else {
      prev.innerHTML = '<div class="cert-missing">جارٍ إعداد الشهادة…</div>';
      btn.disabled = true;
      ensureCertificate().then(function (c) {
        if (c) renderCertificatePanel();
        else prev.innerHTML = '<div class="cert-missing">تعذّر إنشاء الشهادة على هذا الجهاز. تم إبلاغ فريق رفاهـ وستصلك الشهادة بالبريد. للاستفسار: ' + esc(CFG.CONTACT_EMAIL || '') + '</div>';
      });
    }
  }

  // Shown only when the result email went out without the certificate but the browser has it now.
  function renderResendCertificate() {
    var box = $('certResend');
    var r = state.result;
    if (!box) return;
    if (!(r && r.passed && r.emailSent && r.certificatePending && state.certificate)) { box.hidden = true; return; }
    box.hidden = false;
    if (state.certResent) return;
    var b = $('resendCertBtn'), st = $('resendCertStatus');
    b.disabled = false;
    b.onclick = function () {
      b.disabled = true;
      st.className = 'cert-resend__status';
      st.textContent = 'جارٍ إرسال الشهادة…';
      fetch(CFG.APPS_SCRIPT_URL, {
        method: 'POST', redirect: 'follow', cache: 'no-store',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'resendCertificate', certificateId: state.certificateId, certificatePdfBase64: state.certificate.base64 })
      }).then(function (res) { return res.json(); }).then(function (d) {
        if (d && d.ok && d.emailSent) {
          state.certResent = true;
          st.className = 'cert-resend__status is-ok';
          st.innerHTML = 'تم إرسال الشهادة إلى <bdi dir="ltr">' + esc(state.email) + '</bdi>. تحقّق من صندوق الوارد ومجلد الرسائل غير المرغوب فيها <bdi dir="ltr">(Spam / Junk)</bdi>.';
        } else {
          b.disabled = false;
          st.className = 'cert-resend__status is-error';
          st.textContent = (d && d.message) || 'تعذّر إرسال الشهادة. حاول مرة أخرى.';
        }
      }).catch(function () {
        b.disabled = false;
        st.className = 'cert-resend__status is-error';
        st.textContent = 'تعذّر الاتصال. تحقّق من الإنترنت وحاول مرة أخرى.';
      });
    };
  }

  function downloadCertificate() {
    var c = state.certificate;
    if (!c) return;
    var url = URL.createObjectURL(c.blob);
    var a = document.createElement('a');
    a.href = url; a.download = c.fileName; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    state.downloaded = true;
  }

  function animateScore(score, passed) {
    var el = $('scoreValue'), bar = $('scoreRingBar');
    var C = 326.73;
    bar.style.strokeDashoffset = C;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { bar.style.strokeDashoffset = String(C * (1 - score / 100)); });
    });
    if (REDUCED) { el.textContent = score; return; }
    var t0 = performance.now(), dur = 1600;
    function step(t) {
      var p = Math.min(1, (t - t0) / dur);
      var e = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(score * e);
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function celebrate() {
    if (!window.confetti || REDUCED) return;
    var colors = ['#D8A649', '#EBCB80', '#A97C2F', '#003D27', '#0B5138', '#FDFCF8'];
    var end = Date.now() + 2600;
    window.confetti({ particleCount: 160, spread: 100, origin: { y: 0.35 }, colors: colors, zIndex: 70 });
    (function frame() {
      window.confetti({ particleCount: 4, angle: 60, spread: 60, origin: { x: 0, y: 0.6 }, colors: colors, zIndex: 70 });
      window.confetti({ particleCount: 4, angle: 120, spread: 60, origin: { x: 1, y: 0.6 }, colors: colors, zIndex: 70 });
      if (Date.now() < end) requestAnimationFrame(frame);
    })();
    setTimeout(function () { window.confetti({ particleCount: 90, spread: 140, startVelocity: 35, origin: { y: 0.25 }, colors: colors, zIndex: 70 }); }, 1400);
  }

  function renderReview(review, filter) {
    var list = $('reviewList');
    var wrong = review.filter(function (r) { return !r.isCorrect; }).length;
    $('cntAll').textContent = review.length;
    $('cntWrong').textContent = wrong;
    $('cntRight').textContent = review.length - wrong;
    var items = review.filter(function (r) {
      return filter === 'all' || (filter === 'wrong' ? !r.isCorrect : r.isCorrect);
    });
    list.innerHTML = items.map(function (r) {
      var q = Q[r.n - 1];
      var yours = r.chosen, corr = r.correct;
      return '<li class="ri ' + (r.isCorrect ? 'is-right' : 'is-wrong') + '">' +
        '<div class="ri__head"><span class="ri__mark" role="img" aria-label="' + (r.isCorrect ? 'إجابة صحيحة' : 'إجابة خاطئة') + '">' +
        icon(r.isCorrect ? 'i-check' : 'i-x') + '</span><span class="ri__num">السؤال <span dir="ltr">' + r.n + '</span></span>' +
        '<span class="q-tag">' + esc(q.module.replace(/^\d+\s*/, '')) + '</span></div>' +
        '<p class="ri__q">' + esc(q.q) + '</p>' +
        '<div class="ri__ans">' +
        '<div class="ri__a ri__a--yours"><span class="lbl">إجابتك ' + (r.isCorrect ? '✓' : '✗') + '</span><span><b>' + LABELS[yours] + ')</b> ' + esc(q.options[yours]) + '</span></div>' +
        (r.isCorrect ? '' : '<div class="ri__a ri__a--correct"><span class="lbl">الإجابة الصحيحة</span><span><b>' + LABELS[corr] + ')</b> ' + esc(q.options[corr]) + '</span></div>') +
        '</div>' +
        (r.why ? '<p class="ri__why"><b>التوضيح:</b> ' + esc(r.why) + '</p>' : '') +
        '</li>';
    }).join('');
    $('reviewEmpty').hidden = items.length > 0;
  }

  function initResults() {
    $('downloadCertBtn').addEventListener('click', downloadCertificate);
    document.querySelectorAll('.segmented [data-filter]').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('.segmented [data-filter]').forEach(function (x) { x.setAttribute('aria-selected', String(x === b)); });
        if (state.result) renderReview(state.result.review, b.getAttribute('data-filter'));
      });
    });
  }

  // ------------------------------------------------------------------ keyboard + anti-copy
  function initKeyboard() {
    document.addEventListener('keydown', function (e) {
      if (state.phase !== 'exam') return;
      if (document.querySelector('dialog[open]')) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      var tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' && e.target.type !== 'radio') return;
      var map = { '1': 0, '2': 1, '3': 2, '4': 3, '١': 0, '٢': 1, '٣': 2, '٤': 3 };
      if (Object.prototype.hasOwnProperty.call(map, e.key)) {
        var k = map[e.key];
        var r = document.getElementById('q' + state.current + 'o' + k);
        if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); r.focus({ preventScroll: true }); }
        e.preventDefault();
      } else if (e.key === 'ArrowLeft') { e.preventDefault(); go(1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); go(-1); }
    }, true);

    ['copy', 'cut', 'contextmenu'].forEach(function (ev) {
      document.addEventListener(ev, function (e) {
        if (state.phase !== 'exam') return;
        if (e.target.closest && e.target.closest('#qCard')) {
          e.preventDefault();
          if (ev !== 'contextmenu') toast({ title: 'النسخ غير متاح أثناء الاختبار', icon: 'i-ban', variant: 'plain', duration: 2500 });
        }
      });
    });
  }

  // ------------------------------------------------------------------ boot
  function boot() {
    if (!EXAM || !Q || !Q.length) { document.body.innerHTML = '<p style="padding:40px;text-align:center">تعذّر تحميل الأسئلة.</p>'; return; }
    if (!isConfigured()) $('configWarning').hidden = false;
    initName(); initEmail(); initInstructions(); initNavigator(); initDialogs(); initSubmit(); initResults(); initKeyboard();
    $('prevBtn').addEventListener('click', function () { go(-1); });
    $('nextBtn').addEventListener('click', function () { go(1); });
    show('name', { noFocus: true });
  }

  // expose a tiny read-only hook for automated tests (no answers here)
  window.__rafaahState = function () { return { phase: state.phase, answered: answeredCount(), current: state.current }; };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
