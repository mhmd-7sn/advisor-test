/**
 * RAFAAH Financial Coach Program - Final Exam: grading + email service
 * --------------------------------------------------------------------
 * Google Apps Script web app. Deploy ONCE while signed in as mhmd@rafaah.ai:
 *   Deploy > New deployment > Web app > Execute as: Me | Who has access: Anyone
 *
 * The answer key is NOT in this file. It lives in AnswerKey.gs (kept out of the public repo and
 * pasted into the Apps Script project by hand). The public website never receives the correct
 * answers until AFTER a student submits (in the review list).
 *
 * The browser POSTs (Content-Type: text/plain, body = JSON) :
 *   { firstName, lastName, email, answers[50] (0-3), startedAt, submittedAt,
 *     certificateId, certificatePdfBase64 }
 * and receives JSON:
 *   { ok, score, correctCount, passed, review:[{n, chosen, correct, isCorrect, why}], emailSent, ... }
 */

// ============================== SETTINGS (safe to edit) ==============================
var CONFIG = {
  CC_EMAIL: 'mhmd@rafaah.ai',        // copy of every result email goes here
  REPLY_TO: 'mhmd@rafaah.ai',        // where student replies go
  CONTACT_EMAIL: 'mhmd@rafaah.ai',   // shown to students in the email footer
  SENDER_NAME: 'RAFAAH',             // display name of the sender
  PASS_MARK: 70,                     // pass if score >= PASS_MARK (out of 100)
  POINTS_PER_QUESTION: 2,
  TIME_LIMIT_MINUTES: 90,            // keep in sync with site/config.js
  TIME_GRACE_MINUTES: 5,             // tolerance for slow networks
  ENFORCE_TIME_LIMIT: true,          // reject submissions that took longer than limit + grace
  LOGO_URL: 'https://exam.the-wealth-coach.com/assets/img/rafaah-logo-256.png',                      // optional: full https URL of the hosted logo, e.g.
                                     // e.g. https://exam.the-wealth-coach.com/assets/img/rafaah-logo-256.png
  MAX_PDF_BYTES: 4 * 1024 * 1024,    // safety cap for the certificate attachment
  DEDUPE_SECONDS: 6 * 60 * 60,      // a re-sent submission (same certificate ID) is not emailed twice
  CERT_RESEND_SECONDS: 6 * 60 * 60  // how long the results page can still send a missing certificate
};
// =====================================================================================

// ------------------------------------------------------------------ answer key
// The questions, answer key and explanations live in a SEPARATE file, AnswerKey.gs, which is
// NOT in the public GitHub repository. Paste it into this Apps Script project by hand
// (File > + > Script > name it "AnswerKey"). It defines the global RAFAAH_ANSWER_KEY.
function getExam_() {
  var k = (typeof RAFAAH_ANSWER_KEY !== 'undefined') ? RAFAAH_ANSWER_KEY : null;
  if (!k || !k.questions || k.questions.length !== 50 || !k.optionLabels) {
    throw new Error('ANSWER_KEY_MISSING: add AnswerKey.gs (defines RAFAAH_ANSWER_KEY) to this Apps Script project.');
  }
  return k;
}

function answerKeyLoaded_() {
  try { getExam_(); return true; } catch (e) { return false; }
}

var COLORS_ = {
  emerald: '#003D27', emeraldSoft: '#E6EFEA', gold: '#D8A649', goldDeep: '#A97C2F',
  ivory: '#FDFCF8', paper: '#F4F0E7', line: '#E7E1D4', ink: '#1D2B24', muted: '#66716A',
  wrong: '#9C4127', wrongSoft: '#F6E9E3'
};

// ------------------------------------------------------------------ web entry points
function doPost(e) {
  var result;
  try {
    var raw = e && e.postData && e.postData.contents;
    var payload = JSON.parse(raw || '');
    result = (payload && payload.action === 'resendCertificate')
      ? handleResendCertificate_(payload, gasEnv_())
      : handleSubmission_(payload, gasEnv_());
  } catch (err) {
    result = { ok: false, error: 'bad_request', message: 'تعذّرت قراءة البيانات المرسلة. يُرجى المحاولة مرة أخرى.' };
  }
  return jsonOut_(result);
}

/** Health check: open the /exec URL in a browser to confirm the deployment works. */
function doGet() {
  var loaded = answerKeyLoaded_();
  return jsonOut_({ ok: loaded, service: 'RAFAAH exam grader', answerKeyLoaded: loaded,
                    message: loaded ? 'Ready.' : 'AnswerKey.gs is missing from the Apps Script project - grading is disabled.',
                    passMark: CONFIG.PASS_MARK, timeLimitMinutes: CONFIG.TIME_LIMIT_MINUTES });
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Real Google services, injected into the pure logic below (stubbed in local tests). */
function gasEnv_() {
  return {
    now: function () { return Date.now(); },
    cacheGet: function (k) { return CacheService.getScriptCache().get(k); },
    cachePut: function (k, v, s) { CacheService.getScriptCache().put(k, v, s); },
    remainingQuota: function () { return MailApp.getRemainingDailyQuota(); },
    makePdfBlob: function (b64, name) {
      return Utilities.newBlob(Utilities.base64Decode(b64), 'application/pdf', name);
    },
    sendMail: function (msg) { MailApp.sendEmail(msg); },
    formatDate: function (ts) {
      return Utilities.formatDate(new Date(ts), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
    },
    log: function (m) { console.log(m); }
  };
}

// ------------------------------------------------------------------ main flow (pure, env injected)
function handleSubmission_(payload, env) {
  try {
    if (!answerKeyLoaded_()) {
      if (env && env.log) env.log('AnswerKey.gs missing - cannot grade.');
      return { ok: false, error: 'answer_key_missing',
               message: 'خدمة التصحيح غير مهيّأة حاليًا. يُرجى التواصل مع رفاهـ على ' + CONFIG.CONTACT_EMAIL };
    }
    var v = validatePayload_(payload, env.now());
    if (!v.ok) return { ok: false, error: v.error, message: v.message };
    var s = v.value;

    // Same submission received again (e.g. the student pressed "retry" after a network drop
    // but the first request had actually succeeded): return the stored result, do not re-email.
    var cacheKey = 'rafaah_sub_' + s.certificateId;
    var cached = env.cacheGet ? env.cacheGet(cacheKey) : null;
    if (cached) {
      var prev = JSON.parse(cached);
      prev.duplicate = true;
      return prev;
    }

    var result = grade_(s.answers);
    var response = {
      ok: true,
      score: result.score,
      correctCount: result.correctCount,
      total: result.total,
      passMark: CONFIG.PASS_MARK,
      passed: result.passed,
      review: result.review,
      emailSent: false,
      certificateAttached: false
    };

    var pdfBlob = null, pdfIssue = s.pdfIssue || '';
    if (result.passed && s.pdfBase64) {
      try { pdfBlob = env.makePdfBlob(s.pdfBase64, certificateFileName_(s.firstName, s.lastName)); }
      catch (pe) { pdfBlob = null; pdfIssue = 'decode_failed: ' + pe; }
    }

    var mail = buildEmail_(s, result, {
      certificateAttached: !!pdfBlob,
      submittedText: env.formatDate ? env.formatDate(s.submittedAt) : new Date(s.submittedAt).toISOString(),
      durationMinutes: Math.max(1, Math.round((s.submittedAt - s.startedAt) / 60000))
    });

    try {
      var quota = env.remainingQuota ? env.remainingQuota() : 99;
      if (quota < 2) throw new Error('Daily email quota exhausted');
      var msg = {
        to: s.email,
        cc: CONFIG.CC_EMAIL,
        replyTo: CONFIG.REPLY_TO,
        name: CONFIG.SENDER_NAME,
        subject: mail.subject,
        htmlBody: mail.html,
        body: mail.text
      };
      if (pdfBlob) msg.attachments = [pdfBlob];
      env.sendMail(msg);
      response.emailSent = true;
      response.certificateAttached = !!pdfBlob;
    } catch (me) {
      response.emailSent = false;
      response.emailError = 'تعذّر إرسال البريد الإلكتروني. يُرجى التواصل مع رفاهـ على ' + CONFIG.CONTACT_EMAIL;
      if (env.log) env.log('Email failed for ' + s.certificateId + ': ' + me);
    }

    if (response.emailSent && env.cachePut) {
      try { env.cachePut(cacheKey, JSON.stringify(response), CONFIG.DEDUPE_SECONDS); } catch (ce) { /* ignore */ }
    }

    // Passed but no certificate attached: remember the pass for a few hours so the results page can
    // send the certificate later (action "resendCertificate"), and alert the owner by email.
    if (result.passed && !pdfBlob) {
      response.certificatePending = true;
      if (env.cachePut) {
        try {
          env.cachePut(CERT_PENDING_PREFIX_ + s.certificateId, JSON.stringify({
            email: s.email, firstName: s.firstName, lastName: s.lastName, score: result.score, sent: false
          }), CONFIG.CERT_RESEND_SECONDS);
        } catch (ce2) { /* ignore */ }
      }
      notifyOwnerMissingCertificate_(s, result, pdfIssue, env);
    }

    if (env.log) {
      env.log(JSON.stringify({
        event: 'submission', certificateId: s.certificateId, email: s.email,
        name: s.firstName + ' ' + s.lastName, score: result.score, passed: result.passed,
        emailSent: response.emailSent, certificateAttached: !!pdfBlob,
        pdfIssue: result.passed && !pdfBlob ? (pdfIssue || 'unknown') : '',
        clientCertError: s.client.certError, certBytes: s.client.certBytes, device: s.client.ua
      }));
    }
    return response;
  } catch (err) {
    if (env && env.log) env.log('Unexpected error: ' + (err && err.stack || err));
    return { ok: false, error: 'server_error', message: 'حدث خطأ غير متوقع أثناء التصحيح. يُرجى المحاولة مرة أخرى.' };
  }
}

// ------------------------------------------------------------------ validation
var NAME_RE_ = /^[A-Za-zÀ-ÖØ-öø-ſ][A-Za-zÀ-ÖØ-öø-ſ' .’-]*$/;
var EMAIL_RE_ = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
var CERT_ID_RE_ = /^RFCP-\d{8}-[A-Z0-9]{6}$/;

function cleanName_(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
}

function validatePayload_(p, nowMs) {
  var EXAM = getExam_();
  function bad(code, msg) { return { ok: false, error: code, message: msg }; }
  if (!p || typeof p !== 'object') return bad('bad_request', 'طلب غير صالح.');

  var firstName = cleanName_(p.firstName), lastName = cleanName_(p.lastName);
  if (!firstName || !lastName) return bad('invalid_name', 'الاسم الأول واسم العائلة مطلوبان.');
  if (firstName.length > 40 || lastName.length > 40 || !NAME_RE_.test(firstName) || !NAME_RE_.test(lastName)) {
    return bad('invalid_name', 'يجب كتابة الاسم بالأحرف الإنجليزية (اللاتينية) فقط.');
  }

  var email = String(p.email == null ? '' : p.email).trim().toLowerCase();
  if (!EMAIL_RE_.test(email) || email.length > 254) return bad('invalid_email', 'البريد الإلكتروني غير صالح.');

  var n = EXAM.questions.length;
  if (!Array.isArray(p.answers) || p.answers.length !== n) {
    return bad('invalid_answers', 'يجب الإجابة عن جميع الأسئلة (' + n + ' سؤالًا).');
  }
  var answers = [];
  for (var i = 0; i < n; i++) {
    var a = p.answers[i];
    if (typeof a !== 'number' || a % 1 !== 0 || a < 0 || a > 3) {
      return bad('invalid_answers', 'إجابة السؤال ' + (i + 1) + ' غير صالحة أو مفقودة.');
    }
    answers.push(a);
  }

  var startedAt = Number(p.startedAt), submittedAt = Number(p.submittedAt);
  if (!isFinite(startedAt) || !isFinite(submittedAt) || startedAt <= 0 || submittedAt < startedAt) {
    return bad('invalid_time', 'بيانات توقيت الاختبار غير صالحة.');
  }
  if (CONFIG.ENFORCE_TIME_LIMIT &&
      submittedAt - startedAt > (CONFIG.TIME_LIMIT_MINUTES + CONFIG.TIME_GRACE_MINUTES) * 60000) {
    return bad('time_exceeded', 'انتهى الوقت المحدد للاختبار (' + CONFIG.TIME_LIMIT_MINUTES + ' دقيقة). يجب إعادة الاختبار من البداية.');
  }

  var certificateId = String(p.certificateId || '');
  if (!CERT_ID_RE_.test(certificateId)) return bad('invalid_certificate_id', 'رقم الشهادة غير صالح.');

  var pdfCheck = cleanPdf_(p.certificatePdfBase64);

  return { ok: true, value: {
    firstName: firstName, lastName: lastName, email: email, answers: answers,
    startedAt: startedAt, submittedAt: submittedAt, certificateId: certificateId,
    pdfBase64: pdfCheck.pdf, pdfIssue: pdfCheck.issue, client: cleanClient_(p.client)
  } };
}

// ------------------------------------------------------------------ grading
/** Normalises the base64 PDF sent by the browser. Returns {pdf, issue}; pdf is '' when unusable. */
function cleanPdf_(raw) {
  var pdf = String(raw || '').replace(/^data:application\/pdf;[^,]*,/, '').replace(/\s+/g, '');
  if (!pdf) return { pdf: '', issue: 'not_sent_by_browser' };
  if (pdf.indexOf('JVBER') !== 0) return { pdf: '', issue: 'not_a_pdf' };
  if (pdf.length * 0.75 > CONFIG.MAX_PDF_BYTES) return { pdf: '', issue: 'too_large (' + Math.round(pdf.length * 0.75 / 1024) + ' KB)' };
  return { pdf: pdf, issue: '' };
}

/** Diagnostics the browser sends about certificate generation (all optional, truncated). */
function cleanClient_(c) {
  c = (c && typeof c === 'object') ? c : {};
  return {
    certError: String(c.certError || '').slice(0, 300),
    ua: String(c.ua || '').slice(0, 220),
    certBytes: Number(c.certBytes) || 0
  };
}

var CERT_PENDING_PREFIX_ = 'rafaah_certpending_';

/** Short email to the owner when a student passed but no certificate could be attached. */
function notifyOwnerMissingCertificate_(s, result, pdfIssue, env) {
  try {
    if (!env.sendMail || !CONFIG.CC_EMAIL) return;
    var quota = env.remainingQuota ? env.remainingQuota() : 99;
    if (quota < 1) return;
    var name = s.firstName + ' ' + s.lastName;
    var lines = [
      'A student passed the exam but the certificate could not be attached to the result email.',
      '',
      'Student: ' + name,
      'Email: ' + s.email,
      'Score: ' + result.score + ' / 100',
      'Certificate ID: ' + s.certificateId,
      'Server-side reason: ' + (pdfIssue || 'unknown'),
      'Browser-side error: ' + (s.client.certError || '(none reported)'),
      'Device: ' + (s.client.ua || '(unknown)'),
      '',
      'The results page will offer the student a "send my certificate" button for the next ' +
        Math.round(CONFIG.CERT_RESEND_SECONDS / 3600) + ' hours. If you do not receive a confirmation, ' +
        'create the certificate manually with the name and ID above and send it to the student.'
    ];
    env.sendMail({
      to: CONFIG.CC_EMAIL,
      name: CONFIG.SENDER_NAME,
      subject: '[RAFAAH exam] Certificate missing for ' + name + ' (' + s.certificateId + ')',
      body: lines.join('\n')
    });
  } catch (e) {
    if (env.log) env.log('Owner alert failed for ' + s.certificateId + ': ' + e);
  }
}

/** action = "resendCertificate": the results page sends the certificate PDF it generated after the
 *  result email went out without one. Only works for a pass recorded in the last few hours, once. */
function handleResendCertificate_(p, env) {
  try {
    var id = String((p && p.certificateId) || '');
    if (!CERT_ID_RE_.test(id)) return { ok: false, error: 'invalid_certificate_id', message: 'رقم الشهادة غير صالح.' };
    var key = CERT_PENDING_PREFIX_ + id;
    var raw = env.cacheGet ? env.cacheGet(key) : null;
    if (!raw) {
      return { ok: false, error: 'not_found',
               message: 'انتهت صلاحية طلب إرسال الشهادة. يُرجى الرد على رسالة النتيجة وسنرسل لك الشهادة، أو التواصل مع ' + CONFIG.CONTACT_EMAIL };
    }
    var rec = JSON.parse(raw);
    if (rec.sent) return { ok: true, emailSent: true, duplicate: true };
    var chk = cleanPdf_(p.certificatePdfBase64);
    if (!chk.pdf) return { ok: false, error: 'bad_pdf', message: 'ملف الشهادة غير صالح. يُرجى المحاولة مرة أخرى.' };
    var blob = env.makePdfBlob(chk.pdf, certificateFileName_(rec.firstName, rec.lastName));
    var quota = env.remainingQuota ? env.remainingQuota() : 99;
    if (quota < 2) throw new Error('Daily email quota exhausted');
    var name = escapeHtml_(rec.firstName);
    var html = '<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:15px;line-height:1.8;color:#17251E">' +
      '<p>مرحبًا ' + name + '،</p>' +
      '<p>مرفق شهادة إتمام <b>برنامج رفاهـ للمستشار المالي</b> (RAFAAH Financial Coach Program).</p>' +
      '<p>رقم الشهادة: <span dir="ltr">' + escapeHtml_(id) + '</span></p>' +
      '<p>مع خالص التهنئة،<br>Mohammad Hassan · Training Director · RAFAAH.ai</p></div>';
    env.sendMail({
      to: rec.email, cc: CONFIG.CC_EMAIL, replyTo: CONFIG.REPLY_TO, name: CONFIG.SENDER_NAME,
      subject: 'شهادتك: برنامج رفاهـ للمستشار المالي — ' + rec.firstName + ' ' + rec.lastName,
      htmlBody: html,
      body: 'مرفق شهادة إتمام برنامج رفاهـ للمستشار المالي. رقم الشهادة: ' + id,
      attachments: [blob]
    });
    rec.sent = true;
    try { env.cachePut(key, JSON.stringify(rec), CONFIG.CERT_RESEND_SECONDS); } catch (ce) { /* ignore */ }
    if (env.log) env.log(JSON.stringify({ event: 'certificate_resent', certificateId: id, email: rec.email }));
    return { ok: true, emailSent: true };
  } catch (err) {
    if (env && env.log) env.log('Resend failed: ' + (err && err.stack || err));
    return { ok: false, error: 'server_error', message: 'تعذّر إرسال الشهادة. يُرجى المحاولة مرة أخرى أو التواصل مع ' + CONFIG.CONTACT_EMAIL };
  }
}

function grade_(answers) {
  var EXAM = getExam_();
  var review = [], correct = 0;
  for (var i = 0; i < EXAM.questions.length; i++) {
    var q = EXAM.questions[i];
    var ok = answers[i] === q.answer;
    if (ok) correct++;
    review.push({ n: q.n, chosen: answers[i], correct: q.answer, isCorrect: ok, why: q.why });
  }
  var score = correct * CONFIG.POINTS_PER_QUESTION;
  return { score: score, correctCount: correct, total: EXAM.questions.length,
           passed: score >= CONFIG.PASS_MARK, review: review };
}

// ------------------------------------------------------------------ email
function escapeHtml_(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function certificateFileName_(first, last) {
  function slug(x) {
    return String(x).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[\s.]+/g, '-')
      .replace(/[^A-Za-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'Student';
  }
  return 'RAFAAH-Certificate-' + slug(first) + '-' + slug(last) + '.pdf';
}

function buildSubject_(s, result) {
  return result.passed
    ? 'مبارك يا ' + s.firstName + '! اجتزت الاختبار النهائي لبرنامج رفاهـ للمستشار المالي'
    : 'نتيجة الاختبار النهائي | برنامج رفاهـ للمستشار المالي';
}

function buildEmail_(s, result, opts) {
  var EXAM = getExam_();
  opts = opts || {};
  var C = COLORS_, L = EXAM.optionLabels;
  var fullName = escapeHtml_(s.firstName + ' ' + s.lastName);
  var wrongCount = result.total - result.correctCount;
  var font = "'Noto Sans Arabic',Tahoma,Arial,sans-serif";

  var logo = CONFIG.LOGO_URL
    ? '<img src="' + escapeHtml_(CONFIG.LOGO_URL) + '" width="96" height="96" alt="RAFAAH" style="display:block;margin:0 auto 10px;width:96px;height:96px;border:0">'
    : '';

  var headline, intro, statusPill, extra;
  if (result.passed) {
    headline = 'مبارك يا <bdi>' + escapeHtml_(s.firstName) + '</bdi>! لقد اجتزت الاختبار النهائي بنجاح';
    intro = 'يسعدنا أن نهنئك على إتمام <b>برنامج رفاهـ للمستشار المالي</b> (RAFAAH Financial Coach Program). ' +
            'جهدك والتزامك طوال البرنامج يستحقان التقدير، ونتمنى لك مسيرة مهنية مزدهرة.';
    statusPill = '<span style="display:inline-block;padding:6px 16px;border-radius:20px;background:' + C.emerald + ';color:#fff;font-weight:700;font-size:14px">ناجح</span>';
    extra = opts.certificateAttached
      ? '<p style="margin:18px 0 0;padding:14px 16px;background:' + C.paper + ';border-right:3px solid ' + C.gold + ';border-radius:8px;font-size:14px;line-height:1.9">' +
        'شهادة إتمام البرنامج مرفقة بهذه الرسالة بصيغة PDF، وهي صادرة باسم <bdi dir="ltr"><b>' + fullName + '</b></bdi>.<br>' +
        'رقم الشهادة: <bdi dir="ltr" style="font-family:Georgia,serif;letter-spacing:1px">' + escapeHtml_(s.certificateId) + '</bdi></p>'
      : '<p style="margin:18px 0 0;padding:14px 16px;background:' + C.paper + ';border-radius:8px;font-size:14px;line-height:1.9">' +
        'لم نتمكن من إرفاق الشهادة بهذه الرسالة لأسباب تقنية، وتم إبلاغ فريق رفاهـ. ستصلك الشهادة في رسالة منفصلة، ويمكنك أيضًا الرد على هذا البريد. رقم الشهادة: <bdi dir="ltr">' + escapeHtml_(s.certificateId) + '</bdi></p>';
  } else {
    headline = 'حظًا أوفر يا <bdi>' + escapeHtml_(s.firstName) + '</bdi>، المحاولة القادمة أقرب';
    intro = 'شكرًا لك على أداء الاختبار النهائي لـ<b>برنامج رفاهـ للمستشار المالي</b>. لم تصل هذه المرة إلى درجة النجاح (' +
            CONFIG.PASS_MARK + ' من 100)، لكن كل محاولة تقرّبك من الهدف. راجع الإجابات والتوضيحات أدناه بهدوء، ' +
            'وركّز على المحاور التي تحتاج إلى تعزيز، ثم أعد المحاولة لاحقًا ونحن واثقون من قدرتك على النجاح.';
    statusPill = '<span style="display:inline-block;padding:6px 16px;border-radius:20px;background:' + C.wrongSoft + ';color:' + C.wrong + ';font-weight:700;font-size:14px">لم تجتز هذه المرة</span>';
    extra = '';
  }

  var rows = [];
  for (var i = 0; i < result.review.length; i++) {
    var r = result.review[i], q = EXAM.questions[i];
    var mark = r.isCorrect
      ? '<span style="display:inline-block;width:28px;height:28px;line-height:28px;border-radius:14px;text-align:center;background:' + C.emeraldSoft + ';color:' + C.emerald + ';font-weight:700">&#10003;</span>'
      : '<span style="display:inline-block;width:28px;height:28px;line-height:28px;border-radius:14px;text-align:center;background:' + C.wrongSoft + ';color:' + C.wrong + ';font-weight:700">&#10007;</span>';
    var caseTag = q['case'] ? ' &middot; ' + escapeHtml_(q.module) : '';
    rows.push(
      '<tr><td style="padding:14px 0;border-top:1px solid ' + C.line + ';vertical-align:top;width:40px">' + mark + '</td>' +
      '<td style="padding:14px 0;border-top:1px solid ' + C.line + ';font-size:14px;line-height:1.8">' +
      '<div style="font-size:12px;color:' + C.muted + '">السؤال ' + r.n + caseTag + '</div>' +
      '<div style="font-weight:700;color:' + C.ink + '">' + escapeHtml_(q.q) + '</div>' +
      '<div style="color:' + (r.isCorrect ? C.emerald : C.wrong) + '">إجابتك: ' + L[r.chosen] + ') ' + escapeHtml_(q.options[r.chosen]) + '</div>' +
      '<div style="color:' + C.emerald + '">الإجابة الصحيحة: ' + L[r.correct] + ') ' + escapeHtml_(q.options[r.correct]) + '</div>' +
      '<div style="color:' + C.muted + ';font-size:13px">توضيح: ' + escapeHtml_(r.why) + '</div>' +
      '</td></tr>'
    );
  }

  var html =
    '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>RAFAAH</title></head>' +
    '<body style="margin:0;padding:0;background:' + C.paper + '">' +
    '<div dir="rtl" style="background:' + C.paper + ';padding:24px 10px;font-family:' + font + ';color:' + C.ink + ';text-align:right">' +
    '<table role="presentation" dir="rtl" width="100%" cellpadding="0" cellspacing="0" style="max-width:680px;margin:0 auto;background:' + C.ivory + ';border:1px solid ' + C.line + ';border-radius:14px;border-collapse:separate">' +
    // header
    '<tr><td style="padding:28px 24px 18px;text-align:center">' + logo +
    '<div dir="ltr" style="font-family:\'EB Garamond\',Georgia,serif;font-size:18px;letter-spacing:5px;color:' + C.emerald + '">RAFAAH.ai</div>' +
    '<div dir="ltr" style="font-family:Georgia,serif;font-size:11px;letter-spacing:3px;color:' + C.goldDeep + ';margin-top:6px">FINANCIAL COACH PROGRAM &middot; FINAL EXAM</div>' +
    '</td></tr>' +
    '<tr><td style="height:3px;line-height:3px;font-size:0;background-color:' + C.gold + ';background-image:linear-gradient(90deg,#A97C2F,#E9C77A,#D8A649,#A97C2F)">&nbsp;</td></tr>' +
    // summary
    '<tr><td style="padding:26px 24px 8px">' +
    '<h1 style="margin:0 0 10px;font-size:22px;line-height:1.6;color:' + C.emerald + '">' + headline + '</h1>' +
    '<p style="margin:0;font-size:15px;line-height:1.9">' + intro + '</p>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px;background:#fff;border:1px solid ' + C.line + ';border-radius:12px">' +
    '<tr><td style="padding:18px;text-align:center;width:50%;border-left:1px solid ' + C.line + '">' +
    '<div style="font-size:12px;color:' + C.muted + '">الدرجة</div>' +
    '<div dir="ltr" style="font-family:Georgia,serif;font-size:38px;font-weight:700;color:' + (result.passed ? C.emerald : C.wrong) + '">' + result.score + '<span style="font-size:18px;color:' + C.muted + '"> / 100</span></div>' +
    '</td><td style="padding:18px;text-align:center">' + statusPill +
    '<div style="font-size:13px;color:' + C.muted + ';margin-top:10px;line-height:1.8">إجابات صحيحة: <b>' + result.correctCount + '</b> &middot; خاطئة: <b>' + wrongCount + '</b><br>درجة النجاح: ' + CONFIG.PASS_MARK + ' من 100</div>' +
    '</td></tr></table>' + extra +
    '<p style="margin:16px 0 0;font-size:12px;color:' + C.muted + ';line-height:1.8">المتدرّب: <bdi dir="ltr">' + fullName + '</bdi> &middot; وقت التسليم: <bdi dir="ltr">' + escapeHtml_(opts.submittedText || '') + '</bdi>' +
    (opts.durationMinutes ? ' &middot; المدة: ' + opts.durationMinutes + ' دقيقة' : '') + '</p>' +
    '</td></tr>' +
    // review
    '<tr><td style="padding:22px 24px 6px">' +
    '<div dir="ltr" style="font-family:Georgia,serif;font-size:11px;letter-spacing:3px;color:' + C.goldDeep + ';text-align:right">ANSWER REVIEW</div>' +
    '<h2 style="margin:4px 0 6px;font-size:18px;color:' + C.emerald + '">مراجعة الإجابات (' + result.total + ' سؤالًا)</h2>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + rows.join('') + '</table>' +
    '</td></tr>' +
    // footer
    '<tr><td style="padding:20px 24px 26px;border-top:1px solid ' + C.line + ';font-size:12px;color:' + C.muted + ';line-height:1.9;text-align:center">' +
    'للاستفسار: <a href="mailto:' + CONFIG.CONTACT_EMAIL + '" style="color:' + C.emerald + '">' + CONFIG.CONTACT_EMAIL + '</a><br>' +
    '<span dir="ltr">Mohammad Hassan &middot; Training Director &middot; RAFAAH.ai</span>' +
    '</td></tr>' +
    '</table></div></body></html>';

  var text = [];
  text.push(result.passed ? 'مبارك! لقد اجتزت الاختبار النهائي لبرنامج رفاهـ للمستشار المالي.' : 'نتيجة الاختبار النهائي لبرنامج رفاهـ للمستشار المالي.');
  text.push('المتدرّب: ' + s.firstName + ' ' + s.lastName);
  text.push('الدرجة: ' + result.score + ' / 100 (' + (result.passed ? 'ناجح' : 'لم تجتز هذه المرة') + ') - درجة النجاح ' + CONFIG.PASS_MARK);
  if (result.passed) text.push('رقم الشهادة: ' + s.certificateId);
  text.push('');
  for (var j = 0; j < result.review.length; j++) {
    var rr = result.review[j], qq = EXAM.questions[j];
    text.push((rr.isCorrect ? '[صحيح] ' : '[خطأ] ') + 'السؤال ' + rr.n + ': ' + qq.q);
    text.push('  إجابتك: ' + L[rr.chosen] + ') ' + qq.options[rr.chosen]);
    text.push('  الإجابة الصحيحة: ' + L[rr.correct] + ') ' + qq.options[rr.correct]);
    text.push('  توضيح: ' + rr.why);
  }
  text.push('');
  text.push('للاستفسار: ' + CONFIG.CONTACT_EMAIL);

  return { subject: buildSubject_(s, result), html: html, text: text.join('\n') };
}

// ------------------------------------------------------------------ manual test (run from the editor)
/**
 * Select "sendTestEmailToMe" in the editor toolbar and press Run.
 * Sends a sample PASS email (no attachment) to CONFIG.CC_EMAIL only - useful to check
 * authorisation and how the email looks.
 */
function sendTestEmailToMe() {
  var EXAM = getExam_();
  var me = CONFIG.CC_EMAIL;
  var answers = EXAM.questions.map(function (q, i) { return i < 40 ? q.answer : (q.answer + 1) % 4; });
  var s = { firstName: 'Test', lastName: 'Student', email: me, answers: answers, startedAt: Date.now() - 3600000,
            submittedAt: Date.now(), certificateId: 'RFCP-20260101-TEST00' };
  var result = grade_(answers);
  var mail = buildEmail_(s, result, { certificateAttached: false, submittedText: new Date().toString(), durationMinutes: 60 });
  MailApp.sendEmail({ to: me, subject: '[TEST] ' + mail.subject, htmlBody: mail.html, body: mail.text, name: CONFIG.SENDER_NAME });
  console.log('Test email sent to ' + me + ' (score ' + result.score + '). Remaining daily quota: ' + MailApp.getRemainingDailyQuota());
}
