// موقع مسح QR المستقل (استقبال / مشرف عام / نائب / مؤسس): يمسح كود الطالب أو يكتب الكود (8 أرقام)،
// يعرض صورته وبياناته للتأكد، ويسجّل الحضور.
// الحضور اللي بيتسجّل من هنا مبيتلغيش من هنا ولا من واجهة المدرب (التصحيح لمؤسس/نائب من كشف الحضور).
// بيتحمّل بعد app.js (بيستخدم mk / INPUT / db / fmt / slotsText / PHOTO_BUCKET / photoPath منه).
const SCAN_ERR = {
    invalid_token: 'الكود غير صحيح أو انتهى. اطلب من الطالب كود جديد.',
    too_many_attempts: 'محاولات غلط كتير. استنى 10 دقايق وحاول تاني.',
    expired_token: 'الكود انتهى. اطلب من الطالب يضغط "إنشاء كود جديد".',
    used_token: 'الكود ده اتستخدم قبل كده. اطلب من الطالب كود جديد.',
    forbidden: 'مش مصرّح لك بالعملية دي.',
    not_found: 'المجموعة غير موجودة أو موقوفة.',
    not_member: 'الطالب مش عضو في المجموعة دي.',
    no_active_subscription: 'مفيش اشتراك ساري للطالب ده، أو حصصه خلصت.',
};
const scanErr = e => {
    const m = String((e && e.message) || '');
    const k = Object.keys(SCAN_ERR).find(x => m.includes(x));
    return k ? SCAN_ERR[k] : 'تعذر تنفيذ العملية. حاول مرة تانية.';
};
// الكود: 64 حرف hex. الـ QR بيحمل رابط بينتهي بـ #t=<الكود>.
const scanTokenFrom = text => {
    const m = /(?:[#&?]t=|^)([0-9a-f]{64})$/i.exec(String(text || '').trim());
    return m ? m[1].toLowerCase() : null;
};

const scanState = { stream: null, active: false, timer: null, busy: false, detector: null, mode: null };
let scanUI = null;

window.initScan = function () { buildScanView(); startScan(); };   // الموقع كله شاشة المسح
window.startScan = function () { resetScan(); };
window.stopScan = function () { stopCamera(); };

const scanSay = text => { if (scanUI) scanUI.hint.textContent = text || ''; };
const chip = text => mk('span', 'inline-block text-xs bg-slate-900/80 border border-slate-700 rounded-full px-2.5 py-0.5 text-slate-300', text);

function buildScanView() {
    // إطار الكاميرا: فاضي لحد ما الموظف يختار "كاميرا"
    const video = Object.assign(mk('video', 'hidden w-full h-full object-cover'), { playsInline: true, muted: true });
    video.setAttribute('playsinline', '');
    const idle = mk('div', 'absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-500');
    idle.append(mk('span', 'text-4xl', '📷'), mk('span', 'text-xs', 'اختار "كاميرا" لبدء المسح'));
    const line = mk('div', 'scan-line hidden');
    const frame = mk('div', 'scan-frame mx-auto mb-3 w-full max-w-xs aspect-square overflow-hidden rounded-3xl bg-slate-900 border border-slate-700');
    frame.append(video, idle, line, ...['tl', 'tr', 'bl', 'br'].map(c => mk('span', 'scan-corner ' + c)));

    // اختيار الطريقة: كاميرا أو كود
    const start = mk('button', '', 'كاميرا');
    const codeBtn = mk('button', '', 'إدخال الكود');
    const seg = mk('div', 'grid grid-cols-2 gap-1 bg-slate-900/70 p-1 rounded-2xl mb-4');
    seg.append(start, codeBtn);

    const code = Object.assign(mk('input', INPUT + ' text-center text-lg tracking-widest'),
        { type: 'text', inputMode: 'numeric', dir: 'ltr', maxLength: 9, placeholder: '0000 0000', autocomplete: 'off' });
    const codeGo = mk('button', 'btn-coral px-5 py-2 text-sm disabled:opacity-60', 'عرض');
    const codeRow = mk('div', 'flex gap-2'); codeRow.append(code, codeGo);
    const codePanel = mk('div', 'hidden max-w-xs mx-auto text-center py-3');
    codePanel.append(mk('p', 'text-sm text-slate-300 mb-3', 'اكتب الكود المكوّن من 8 أرقام الظاهر في صفحة الطالب'), codeRow);

    const hint = mk('p', 'text-sm text-slate-400 mt-3 min-h-[1.25rem] text-center');
    const startBox = mk('div', 'rounded-3xl bg-slate-800/60 backdrop-blur border border-slate-700/70 p-4 shadow-xl');
    startBox.append(seg, frame, codePanel, hint);
    const result = mk('div', 'max-w-lg mx-auto');

    $('scanView').replaceChildren(
        mk('p', 'text-center text-sm text-slate-400 mb-4', 'اطلب من الطالب يفتح صفحته ويضغط "إظهار كود الحضور"، وامسح الـ QR أو اكتب الكود اللي جنبه.'),
        startBox, result);
    scanUI = { video, idle, line, frame, start, codeBtn, hint, startBox, result, codePanel, code };

    start.onclick = startCamera;
    codeBtn.onclick = openCodePanel;
    const useCode = () => {
        const c = code.value.replace(/\D/g, '');
        if (c.length !== 8) return scanSay('الكود لازم يكون 8 أرقام.');
        handleToken(c);
    };
    codeGo.onclick = useCode;
    code.addEventListener('keydown', e => { if (e.key === 'Enter') useCode(); });
    code.addEventListener('input', () => {            // تنسيق 1234 5678
        const d = code.value.replace(/\D/g, '').slice(0, 8);
        code.value = d.length > 4 ? d.slice(0, 4) + ' ' + d.slice(4) : d;
    });
    paintMode();
}

function paintMode() {
    const on = 'py-2 rounded-xl text-sm font-bold transition bg-sky-500 text-slate-950 shadow';
    const off = 'py-2 rounded-xl text-sm font-bold transition text-slate-300 hover:bg-slate-700/60';
    scanUI.start.className = scanState.mode === 'camera' ? on : off;
    scanUI.codeBtn.className = scanState.mode === 'code' ? on : off;
}
function setCam(active) {
    scanUI.video.classList.toggle('hidden', !active);
    scanUI.line.classList.toggle('hidden', !active);
    scanUI.idle.classList.toggle('hidden', active);
}

function openCodePanel() {
    stopCamera();
    scanState.mode = 'code';
    paintMode();
    scanUI.result.replaceChildren();
    scanUI.startBox.classList.remove('hidden');
    scanUI.frame.classList.add('hidden');
    scanUI.codePanel.classList.remove('hidden');
    scanSay('');
    scanUI.code.value = '';
    scanUI.code.focus();
}

function resetScan() {
    if (!scanUI) return;
    stopCamera();
    scanState.mode = null;
    paintMode();
    scanUI.result.replaceChildren();
    scanUI.startBox.classList.remove('hidden');
    scanUI.frame.classList.remove('hidden');
    scanUI.codePanel.classList.add('hidden');
    scanSay('');
}

function stopCamera() {
    scanState.active = false;
    clearTimeout(scanState.timer);
    if (scanState.stream) { scanState.stream.getTracks().forEach(t => t.stop()); scanState.stream = null; }
    if (scanUI) { scanUI.video.srcObject = null; setCam(false); }
}

async function startCamera() {
    if (scanState.active) return;
    const { video, frame } = scanUI;
    scanUI.codePanel.classList.add('hidden');
    scanUI.result.replaceChildren();
    frame.classList.remove('hidden');
    scanState.mode = 'camera';
    paintMode();
    scanSay('');
    const fail = text => { scanState.mode = null; paintMode(); scanSay(text); };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
        return fail('المتصفح ده مش بيدعم الكاميرا (أو الموقع مش على HTTPS). استخدم "إدخال الكود" بدل كده.');
    if (!scanState.detector && 'BarcodeDetector' in window) {
        try {
            const formats = await BarcodeDetector.getSupportedFormats();
            if (formats.includes('qr_code')) scanState.detector = new BarcodeDetector({ formats: ['qr_code'] });
        } catch (_) { /* هنستخدم jsQR */ }
    }
    if (!scanState.detector && typeof jsQR === 'undefined')
        return fail('تعذر تحميل مكتبة قراءة الكود. تأكد من الإنترنت وحدّث الصفحة.');

    try {
        scanState.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    } catch (err) {
        console.error('camera error:', err);
        return fail('تعذر تشغيل الكاميرا. اسمح للموقع بالكاميرا من إعدادات المتصفح.');
    }
    video.srcObject = scanState.stream;
    try { await video.play(); } catch (_) { /* بيشتغل لما الفيديو يجهز */ }
    setCam(true);
    scanSay('وجّه الكاميرا على كود الطالب...');
    scanState.active = true;
    scanLoop();
}

const scanCanvas = document.createElement('canvas');
async function decodeFrame() {
    const video = scanUI.video;
    if (scanState.detector) {
        const found = await scanState.detector.detect(video);
        return found && found[0] ? found[0].rawValue : null;
    }
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h) return null;
    const k = Math.min(1, 640 / w);
    scanCanvas.width = Math.round(w * k); scanCanvas.height = Math.round(h * k);
    const ctx = scanCanvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(video, 0, 0, scanCanvas.width, scanCanvas.height);
    const img = ctx.getImageData(0, 0, scanCanvas.width, scanCanvas.height);
    const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
    return code ? code.data : null;
}

async function scanLoop() {
    if (!scanState.active) return;
    if (!scanState.busy && scanUI.video.readyState >= 2) {
        scanState.busy = true;
        let text = null;
        try { text = await decodeFrame(); } catch (err) { console.error('decode error:', err); }
        scanState.busy = false;
        if (text) {
            const token = scanTokenFrom(text);
            if (token) { stopCamera(); handleToken(token); return; }
            scanSay('الكود ده مش كود حضور تبع الأكاديمية.');
        }
    }
    scanState.timer = setTimeout(scanLoop, 150);
}

// ---------- عرض الطالب بعد المسح ----------
async function handleToken(token) {
    const { result, startBox } = scanUI;
    startBox.classList.add('hidden');
    result.replaceChildren(mk('p', 'text-center text-slate-400 p-6', 'جاري التحقق من الكود...'));
    const { data, error } = await db.rpc('staff_scan_lookup', { p_secret: token });
    const s = data && data[0];
    if (error || !s) {
        if (error) console.error('scan lookup error:', error);
        return showScanProblem(error ? scanErr(error) : SCAN_ERR.invalid_token);
    }
    renderScanned(token, s);
}

function scanAgain() {
    const m = scanState.mode;
    resetScan();
    if (m === 'camera') startCamera(); else if (m === 'code') openCodePanel();
}

function showScanProblem(text) {
    const box = mk('div', 'pop bg-red-900/20 border border-red-800 rounded-3xl p-5 text-center');
    const again = mk('button', 'mt-4 px-6 py-2 text-sm rounded-xl border border-slate-600 hover:bg-slate-700', 'مسح تاني');
    again.onclick = scanAgain;
    box.append(mk('p', 'text-3xl mb-2', '⚠️'), mk('p', 'text-red-300 font-bold', text), again);
    scanUI.result.replaceChildren(box);
}

function renderScanned(token, s) {
    const card = mk('div', 'pop bg-slate-800/70 backdrop-blur border border-slate-700/70 rounded-3xl p-4 shadow-xl');

    // الصورة والاسم (التأكد من هوية الطالب)
    const head = mk('div', 'flex items-center gap-4 mb-4');
    const photoWrap = mk('div', 'w-20 h-20 shrink-0 rounded-2xl overflow-hidden bg-slate-900 ring-2 ring-sky-500/50 flex items-center justify-center text-3xl text-slate-600', '👤');
    const info = mk('div');
    const chips = mk('div', 'flex flex-wrap gap-1.5 mt-2');
    chips.append(chip('عضوية #' + s.membership_number), chip(s.age + ' سنة'));
    info.append(mk('p', 'text-xl font-black', s.name), chips);
    head.append(photoWrap, info);
    card.append(head);
    db.storage.from(PHOTO_BUCKET).createSignedUrl(photoPath(s.student_id), 120).then(({ data }) => {
        if (!data || !data.signedUrl) return;
        photoWrap.className = 'w-20 h-20 shrink-0 rounded-2xl overflow-hidden bg-slate-900 ring-2 ring-sky-500/50';
        photoWrap.replaceChildren(Object.assign(mk('img', 'w-full h-full object-cover'), { src: data.signedUrl, alt: s.name }));
    });

    // الاشتراك
    const hasSub = s.remaining !== null && s.remaining !== undefined;
    const low = hasSub && s.remaining <= 2;
    const subBox = mk('div', 'rounded-2xl p-3 mb-4 flex items-center justify-between gap-3 border ' +
        (!hasSub ? 'border-red-800 bg-red-900/20' : 'border-sky-700/50 bg-gradient-to-l from-sky-900/60 to-slate-900'));
    if (hasSub) {
        const l = mk('div');
        l.append(mk('p', 'font-bold', s.sub_name || 'اشتراك'), mk('p', 'text-xs text-slate-400 mt-0.5', 'ينتهي ' + fmt(s.sub_end)));
        const r = mk('div', 'text-center shrink-0');
        r.append(mk('p', 'text-3xl font-black leading-none ' + (low ? 'text-yellow-400' : 'text-sky-300'), String(s.remaining)),
            mk('p', 'text-xs mt-1 ' + (low ? 'text-yellow-400' : 'text-slate-400'), low ? 'حصة (قربت تخلص)' : 'حصة متبقية'));
        subBox.append(l, r);
    } else subBox.append(mk('p', 'text-red-300 font-bold', 'مفيش اشتراك ساري، أو الحصص خلصت.'));
    card.append(subBox);

    // المجموعات + تسجيل الحضور
    const groups = [...(s.groups || [])];
    const dow = new Date().getDay();
    const isToday = g => (g.slots || []).some(x => x.day === dow);
    groups.sort((a, b) => Number(isToday(b)) - Number(isToday(a)));
    const markedAny = groups.some(g => g.marked);
    card.append(mk('p', 'text-sm text-slate-300 font-bold mb-2', 'تسجيل الحضور في:'));
    const list = mk('div');
    if (!groups.length) list.append(mk('p', 'text-sm text-yellow-300', 'الطالب مش عضو في أي مجموعة. ضيفه لمجموعة من تبويب المجموعات الأول.'));

    groups.forEach(g => {
        const row = mk('div', 'flex items-center justify-between gap-3 bg-slate-900/70 border rounded-2xl p-3 mb-2 ' + (isToday(g) ? 'border-sky-600/60' : 'border-slate-700'));
        const gi = mk('div');
        const title = mk('p', 'font-bold');
        title.append(g.name);
        if (isToday(g)) title.append(mk('span', 'text-xs font-bold bg-sky-500 text-slate-950 rounded-full px-2 py-0.5 mr-2', 'النهاردة'));
        gi.append(title, mk('p', 'text-xs text-slate-400 mt-1', slotsText(g.slots)));
        const b = mk('button', 'shrink-0 px-3 py-2 rounded-xl font-bold text-sm disabled:opacity-60 disabled:cursor-not-allowed ' +
            (g.marked ? 'bg-green-700 text-white' : 'btn-coral'), g.marked ? 'مسجّل ✓' : 'تسجيل حضور');
        if (g.marked || !hasSub) b.disabled = true;
        b.onclick = async () => {
            const warn = markedAny && !g.marked ? '\nتنبيه: الطالب مسجّل حضوره النهاردة في مجموعة تانية، وده هيخصم حصة تانية.' : '';
            if (!confirm(`تسجيل حضور ${s.name} في "${g.name}"؟\nهتتخصم حصة، ومينفعش تتلغي من هنا.${warn}`)) return;
            card.querySelectorAll('button').forEach(x => { x.disabled = true; });
            const { data: res, error } = await attendanceRpc('staff_scan_mark', { p_secret: token, p_group_id: g.id });
            if (error) { console.error('scan mark error:', error); return showScanProblem(error.dayMsg || scanErr(error)); }
            if (res === 'invalid_token') return showScanProblem(SCAN_ERR.invalid_token);
            showScanDone(s, g, res === 'marked');
        };
        row.append(gi, b); list.append(row);
    });
    card.append(list);
    card.append(mk('p', 'text-xs text-slate-500 mt-1 mb-2 text-center', 'الكود اتفتح مرة واحدة. لو خرجت من الشاشة دي الطالب هيحتاج كود جديد.'));

    const again = mk('button', 'w-full mt-2 py-2 text-sm rounded-xl border border-slate-600 text-slate-300 hover:bg-slate-700', 'إلغاء ومسح طالب تاني');
    again.onclick = scanAgain;
    card.append(again);
    scanUI.result.replaceChildren(card);
}

function showScanDone(s, g, fresh) {
    const box = mk('div', 'pop border rounded-3xl p-6 text-center ' + (fresh ? 'bg-green-900/20 border-green-700' : 'bg-yellow-900/20 border-yellow-700'));
    box.append(mk('div', 'w-16 h-16 rounded-full mx-auto mb-3 flex items-center justify-center text-3xl ' +
            (fresh ? 'bg-green-500/20 text-green-300' : 'bg-yellow-500/20 text-yellow-300'), fresh ? '✓' : '!'),
        mk('p', 'text-xl font-black ' + (fresh ? 'text-green-300' : 'text-yellow-300'), fresh ? 'تم تسجيل الحضور' : 'الحضور مسجّل بالفعل النهاردة'),
        mk('p', 'font-bold mt-2', s.name), mk('p', 'text-sm text-slate-300', g.name));
    if (fresh && s.remaining !== null && s.remaining !== undefined)
        box.append(mk('p', 'text-sm text-slate-300 mt-2', `باقي ${Math.max(s.remaining - 1, 0)} حصة`));
    const again = mk('button', 'btn-coral px-6 py-2 text-sm mt-4', 'مسح طالب تاني');
    again.onclick = scanAgain;
    box.append(again);
    scanUI.result.replaceChildren(box);
}

// لو النهارده مش يوم المجموعة: رسالة واضحة، والمؤسس بس يقدر يسجلها حصة تعويضية.
async function attendanceRpc(fn, args) {
    let res = await db.rpc(fn, args);
    const m = String((res.error && res.error.message) || '').match(/wrong_day:(.*)/);
    if (!m) return res;
    const msg = `مجموعة الطالب يوم ${m[1]} — النهاردة مش يوم حصته`;
    const { data: role } = await db.rpc('my_staff_role');
    if (role === 'founder' && confirm(msg + '.\nتسجلها حصة تعويضية؟')) return db.rpc(fn, { ...args, p_makeup: true });
    if (role !== 'founder') alert(msg);
    res.error.dayMsg = msg;
    return res;
}
