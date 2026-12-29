// ==========================================================
// موقع مسح QR المستقل. بيدخله: استقبال / مشرف عام / نائب / مؤسس.
// الصلاحيات كلها بتتفرض من قاعدة البيانات (دوال staff_scan_* و RLS). الموقع ده مجرد واجهة.
// ==========================================================
const SUPABASE_URL = 'https://rtoxvtyixqmgsyjqwiqf.supabase.co';
const SUPABASE_KEY = 'sb_publishable_LJeF9wcjvYQMMGVIOIJjSQ_2nDjZ5zX'; // مفتاح عام فقط. لا تحط service_role هنا أبداً
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: 'swim-auth' } });   // نفس المفتاح في المواقع التلاتة: دخول واحد يفتح كل حاجة
// رقم الهاتف أو الإيميل: الموظف بيدخل بأي واحد فيهم. الرقم بيتحوّل لإيميل داخلي (زي حسابات الطلاب).
const PHONE_EMAIL_DOMAIN = 'students.swimacademy-app.com';
const toLoginEmail = v => {
    const t = String(v || '').trim();
    if (t.includes('@')) return t.toLowerCase();
    const d = t.replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/\D/g, '');
    return d + '@' + PHONE_EMAIL_DOMAIN;
};
// رابط صفحة "منصاتي" (موقع الطلاب). المواقع التلاتة على نفس الدومين، فالرابط نسبي.
const PORTAL_URL = '../captain.m.abdelkader/portal.html?stay=1';
function addPortalLink() {
    const lo = $('logoutBtn');
    if (!lo || $('portalLink')) return;
    const a = Object.assign(document.createElement('a'), { id: 'portalLink', href: PORTAL_URL, textContent: 'المنصات' });
    a.className = 'text-slate-300 border border-slate-600 px-4 py-1.5 rounded-full text-sm font-bold hover:bg-slate-700';
    const wrap = document.createElement('div'); wrap.className = 'flex items-center gap-2';
    lo.parentNode.insertBefore(wrap, lo);
    wrap.append(a, lo);
}


// ---------- الحماية من البوتات (Cloudflare Turnstile) ----------
// حط هنا الـ Site Key من Cloudflare (مفتاح عام، مش سر). فاضي = الحماية مقفولة في الصفحة دي.
// الـ Secret Key مكانه Supabase بس: Authentication > Attack Protection. متحطوش هنا ولا تبعتوه لحد.
const TURNSTILE_SITE_KEY = '0x4AAAAAAGzxig4APOxq5cPK';
const CAPTCHA_ON = !!TURNSTILE_SITE_KEY;
let captchaWidget = null;

function initCaptcha(id) {
    const box = document.getElementById(id);
    if (!box || !CAPTCHA_ON) return;
    const render = () => {
        if (!window.turnstile || captchaWidget !== null) return;
        captchaWidget = window.turnstile.render(box, {
            sitekey: TURNSTILE_SITE_KEY, theme: 'dark', language: 'ar', size: 'flexible',
            callback: () => {},
            'expired-callback': () => {},
            'error-callback': () => {},
        });
    };
    if (window.turnstile) { render(); return; }
    window.addEventListener('load', render);
    const t = setInterval(() => { if (window.turnstile) { clearInterval(t); render(); } }, 300);
    setTimeout(() => clearInterval(t), 20000);
}

const captchaToken = () => (CAPTCHA_ON && captchaWidget !== null && window.turnstile)
    ? (window.turnstile.getResponse(captchaWidget) || null) : null;

async function waitForCaptchaToken(ms = 15000) {
    if (!CAPTCHA_ON) return null;
    for (let w = 0; w <= ms; w += 200) {
        const t = captchaToken();
        if (t) return t;
        await new Promise(r => setTimeout(r, 200));
    }
    return null;
}

const resetCaptcha = () => {
    if (captchaWidget !== null && window.turnstile) window.turnstile.reset(captchaWidget);
};
const isCaptchaError = e => /captcha/i.test((e && (e.message || e.code)) || '');
const CAPTCHA_MSG = 'فشل التحقق الأمني. حدّث الصفحة وحاول تاني.';

const $ = id => document.getElementById(id);
const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const fmt = d => d ? new Date(d).toLocaleDateString('en-GB') : '-';
const INPUT = 'w-full bg-slate-900 border border-slate-600 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-sky-500';
const PHOTO_BUCKET = 'student-photos';
const photoPath = id => `${id}/photo.jpg`;
const DAY_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const slotsText = slots => (slots || []).map(s => `${DAY_AR[s.day]} ${s.end ? `من ${s.time} إلى ${s.end}` : s.time}`).join(' • ') || 'بدون مواعيد';
const ROLE_AR = { founder: 'مؤسس', deputy: 'نائب', general_supervisor: 'مشرف عام', coach: 'مدرب', receptionist: 'استقبال' };
const SCAN_ROLES = ['receptionist', 'general_supervisor', 'deputy', 'founder'];

// ---------- الدخول ----------
$('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const captchaToken = await waitForCaptchaToken();
    if (CAPTCHA_ON && !captchaToken) return loginError('التحقق الأمني لسه بيحمّل. استنى ثانيتين وجرب تاني.');
    const btn = e.target.querySelector('button'); btn.disabled = true;
    const { error } = await db.auth.signInWithPassword({ email: toLoginEmail($('email').value), password: $('password').value, options: { captchaToken } });
    btn.disabled = false;
    if (error) {
        resetCaptcha();
        return loginError(error.status === 429 ? 'محاولات كتير. استنى شوية.' : isCaptchaError(error) ? CAPTCHA_MSG : 'البريد أو كلمة السر غير صحيحة.');
    }
    try { await db.auth.signOut({ scope: 'others' }); } catch (_) { /* مش مهم */ }   // أي جلسة تانية للحساب بتتقفل
    boot();
});
function loginError(msg) { $('loginErr').textContent = msg; $('loginErr').classList.remove('hidden'); }
$('logoutBtn').onclick = async () => { window.__loggingOut = true; await db.auth.signOut(); location.reload(); };
// ---------- حساب واحد = جهاز واحد: لو الحساب اتفتح من مكان تاني، هنا بيتسجّل خروج لوحده ----------
// عند الدخول بنقفل كل الجلسات التانية (signOut scope=others)، وهنا بنسأل السيرفر كل 20 ثانية لو جلستنا لسه شغّالة.
let sessionWatchTimer = null;
function startSessionWatch(viewId) {
    if (sessionWatchTimer) return;
    const visible = () => !$(viewId).classList.contains('hidden');
    const kicked = async (why) => {
        if (!visible() || window.__loggingOut) return;
        clearInterval(sessionWatchTimer);
        try { sessionStorage.setItem('kickedMsg', why || '1'); } catch (_) {}
        try { await db.auth.signOut({ scope: 'local' }); } catch (_) {}
        location.reload();
    };
    const check = async () => {
        if (!visible() || window.__loggingOut) return;
        const { data, error } = await db.rpc('my_session_alive');
        if (!error) {
            if (data === false) return kicked();
            const { data: fresh, error: fe } = await db.rpc('scan_session_fresh');      // 7 ساعات من أول دخول
            if (!fe && fresh === false) kicked('expired');
            return;
        }
        // الدالة مش موجودة (step20 ما اتنفذش) أو مشكلة شبكة: نتأكد من الجلسة نفسها
        const { error: uErr } = await db.auth.getUser();
        if (uErr && uErr.name !== 'AuthRetryableFetchError' && [400, 401, 403].includes(uErr.status)) kicked();
    };
    sessionWatchTimer = setInterval(check, 20000);
    setTimeout(check, 3000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    window.addEventListener('focus', check);
    db.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') kicked(); });
}
if (sessionStorage.getItem('kickedMsg')) {
    const why = sessionStorage.getItem('kickedMsg');
    sessionStorage.removeItem('kickedMsg');
    loginError(why === 'expired' ? 'انتهت جلسة المسح (7 ساعات). ادخل من جديد.' : 'اتسجّل خروجك لأن حسابك اتفتح من جهاز تاني.');
}


async function boot() {
    const { data: { session } } = await db.auth.getSession();
    if (!session) return;
    const { data: staff, error: stErr } = await db.from('staff').select('name, role, is_active, mfa_required').eq('id', session.user.id).maybeSingle();
    if (stErr || !staff) {
        const mail = session.user.email || '';
        await db.auth.signOut();
        if (stErr) { console.error(stErr); return loginError('تعذر التحقق من صلاحيتك الآن. حاول مرة تانية بعد شوية.'); }
        if (mail.endsWith('@students.swimacademy-app.com')) return loginError('ده حساب طالب. ادخل بإيميل الموظف.');
        return loginError('هذا الحساب غير مسجّل كموظف.');
    }
    if (!SCAN_ROLES.includes(staff.role) && staff.role !== 'coach') {      // المدرب بيدخل بس لو اتدّاله صلاحية المسح (بتتفحص بعد التحقق بخطوتين)
        await db.auth.signOut();
        return loginError('الحساب ده مش مصرّح له بالدخول لموقع المسح.');
    }
    if (staff.is_active === false) {
        await db.auth.signOut();
        return loginError('الحساب موقوف. تواصل مع الإدارة.');
    }
    // التحقق بخطوتين مش إجباري على كل الماسحين: بيتطلب بس لو الإدارة فعّلته للحساب ده (mfa_required)،
    // أو لو الحساب مربوط بتطبيق أصلاً (مؤسس/نائب/مشرف عام)، لأن السيرفر بيفرضه على الحساب كله.
    if (!(await mfaGate({ required: staff.mfa_required === true }))) {
        await db.auth.signOut();
        return loginError('تعذر إكمال التحقق بخطوتين. حاول تدخل تاني.');
    }
    // صلاحية المسح (step28): الافتراضي حسب الرتبة، والمؤسس يقدر يمنعها أو يديها لأي حد. لو الدالة مش موجودة نرجع للرتبة.
    { const { data: pm, error: pe } = await db.rpc('my_permissions');
      const allowed = (!pe && pm) ? pm.scan !== 'deny' : SCAN_ROLES.includes(staff.role);
      if (!allowed) { await db.auth.signOut(); return loginError('الحساب ده مش مصرّح له بالمسح.'); } }
    // جلسة المسح 7 ساعات من أول دخول (السيرفر كمان بيرفض المسح بعدها)
    { const { data: fresh, error: fe } = await db.rpc('scan_session_fresh');
      if (!fe && fresh === false) { await db.auth.signOut(); return loginError('انتهت جلسة المسح (7 ساعات). ادخل من جديد.'); } }
    const { data: mustChange, error: mcErr } = await db.rpc('my_must_change_password');
    if (mcErr) console.error('my_must_change_password error (step14 اتنفذ؟):', mcErr);     // كلمة سر مؤقتة؟
    if (mustChange === true) await forcePasswordChange();

    $('loginView').classList.add('hidden');
    $('appView').classList.remove('hidden');
    startSessionWatch('appView');
    $('who').textContent = `${staff.name} • ${ROLE_AR[staff.role] || staff.role}`;
    if (['founder', 'deputy', 'general_supervisor'].includes(staff.role)) addPortalLink();     // عنده أكتر من منصة
    if (window.initScan) initScan();
}

// ---------- عين إظهار/إخفاء كلمة السر ----------
const EYE_ON = '<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8"><path stroke-linecap="round" stroke-linejoin="round" d="M2.04 12.32a1 1 0 0 1 0-.64C3.42 7.51 7.36 4.5 12 4.5c4.64 0 8.57 3.01 9.96 7.18.07.21.07.43 0 .64C20.58 16.49 16.64 19.5 12 19.5c-4.64 0-8.57-3.01-9.96-7.18Z"/><path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"/></svg>';
const EYE_OFF = '<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8"><path stroke-linecap="round" stroke-linejoin="round" d="M3.98 8.22A10.48 10.48 0 0 0 1.93 12c1.39 4.18 5.33 7.19 9.97 7.19 1.99 0 3.84-.55 5.42-1.51M6.23 6.23A10.45 10.45 0 0 1 12 4.5c4.64 0 8.58 3.01 9.97 7.18a10.5 10.5 0 0 1-4.29 5.45M6.23 6.23 3 3m3.23 3.23 3.65 3.65m7.89 7.89L21 21m-3.23-3.23-3.65-3.65m0 0a3 3 0 1 0-4.24-4.24m4.24 4.24L9.88 9.88"/></svg>';
function eyeWrap(input, margin) {
    const wrap = mk('div', 'relative ' + (margin || ''));
    if (input.parentNode) input.parentNode.insertBefore(wrap, input);
    wrap.append(input);
    input.classList.add('pl-12');
    const b = Object.assign(mk('button', 'absolute inset-y-0 left-0 px-4 text-slate-400 hover:text-sky-400 transition'), { type: 'button' });
    b.setAttribute('aria-label', 'إظهار كلمة السر');
    b.innerHTML = EYE_ON;
    b.onclick = () => {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        b.innerHTML = show ? EYE_OFF : EYE_ON;
        b.setAttribute('aria-label', show ? 'إخفاء كلمة السر' : 'إظهار كلمة السر');
    };
    wrap.append(b);
    return wrap;
}

eyeWrap($('password'), 'mb-4');
initCaptcha('captchaBox');                // عين كلمة السر في شاشة الدخول

// ---------- تغيير كلمة السر الإجباري (أول دخول بكلمة مؤقتة) ----------
function forcePasswordChange() {
    return new Promise(resolve => {
        const wrap = mk('div', 'fixed inset-0 z-[70] bg-slate-900 flex items-center justify-center p-4');
        const card = mk('form', 'w-full max-w-sm bg-slate-800 border border-slate-700 rounded-3xl p-6 shadow-2xl');
        const p1 = Object.assign(mk('input', INPUT), { type: 'password', dir: 'ltr', required: true, minLength: 10, autocomplete: 'new-password' });
        const p2 = Object.assign(mk('input', INPUT), { type: 'password', dir: 'ltr', required: true, minLength: 10, autocomplete: 'new-password' });
        const err = mk('p', 'hidden text-sm text-red-400 mb-3');
        const go = mk('button', 'btn-coral w-full py-2.5 disabled:opacity-60', 'حفظ كلمة السر والدخول');
        const out = Object.assign(mk('button', 'w-full mt-3 text-sm text-slate-400 hover:text-white', 'خروج'), { type: 'button' });
        out.onclick = async () => { await db.auth.signOut(); location.reload(); };
        card.append(mk('h1', 'text-xl font-black mb-1', 'اختار كلمة سر جديدة'),
            mk('p', 'text-slate-400 text-sm mb-4', 'الكلمة اللي دخلت بيها مؤقتة. اختار كلمة سر خاصة بيك (10 حروف على الأقل) علشان تكمّل.'),
            mk('label', 'block text-sm text-slate-300 mb-1', 'كلمة السر الجديدة'), eyeWrap(p1, 'mb-3'),
            mk('label', 'block text-sm text-slate-300 mb-1', 'أعد كتابتها'), eyeWrap(p2, 'mb-3'), err, go, out);
        card.addEventListener('submit', async e => {
            e.preventDefault();
            err.classList.add('hidden');
            if (p1.value.length < 10) { err.textContent = 'كلمة السر لازم تكون 10 حروف على الأقل.'; return err.classList.remove('hidden'); }
        if (!/[a-z]/.test(p1.value) || !/[A-Z]/.test(p1.value) || !/[0-9]/.test(p1.value) || !/[^A-Za-z0-9]/.test(p1.value)) { err.textContent = 'كلمة السر لازم يكون فيها حرف كبير وحرف صغير ورقم ورمز.'; return err.classList.remove('hidden'); }
            if (p1.value !== p2.value) { err.textContent = 'الكلمتين مش متطابقتين.'; return err.classList.remove('hidden'); }
            go.disabled = true;
            const { error } = await db.auth.updateUser({ password: p1.value });
            if (error) {
                console.error('update password error:', error);
                go.disabled = false;
                err.textContent = 'تعذر تغيير كلمة السر (ممكن تكون ضعيفة أو نفس القديمة). جرّب كلمة تانية.';
                return err.classList.remove('hidden');
            }
            const { error: e2 } = await db.rpc('clear_must_change_password');
            if (e2) { console.error('clear flag error:', e2); go.disabled = false; err.textContent = 'اتغيّرت كلمة السر لكن تعذر إكمال الدخول. حاول تدخل بالكلمة الجديدة.'; return err.classList.remove('hidden'); }
            wrap.remove();
            resolve();
        });
        wrap.append(card); document.body.append(wrap);
        p1.focus();
    });
}

// عين إظهار كلمة السر لأي خانة بتظهر بعد تحميل الصفحة كمان
(() => {
    const add = () => document.querySelectorAll('input[type="password"]').forEach(input => {
        if (input.dataset.eye || input.parentElement.querySelector(':scope > button[aria-label*="كلمة السر"]')) return;
        input.dataset.eye = '1';
        const wrap = document.createElement('div');
        wrap.style.position = 'relative';
        input.before(wrap);
        wrap.append(input);
        if (input.classList.contains('mb-4')) { input.classList.remove('mb-4'); wrap.style.marginBottom = '1rem'; }
        input.style.paddingLeft = '3rem';
        const b = Object.assign(document.createElement('button'), { type: 'button', textContent: '👁' });
        b.setAttribute('aria-label', 'إظهار أو إخفاء كلمة السر');
        b.style.cssText = 'position:absolute;left:0;top:0;bottom:0;padding:0 .9rem;';
        b.onclick = () => { const show = input.type === 'password'; input.type = show ? 'text' : 'password'; b.textContent = show ? '🙈' : '👁'; };
        wrap.append(b);
    });
    const start = () => { add(); new MutationObserver(add).observe(document.body, { childList: true, subtree: true }); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start)); else start();
})();

// قايمة شروط كلمة السر الجديدة، بتتعلّم وإنت بتكتب
(() => {
    const RULES = [['حرف كبير (A-Z)', /[A-Z]/], ['حرف صغير (a-z)', /[a-z]/], ['رقم', /[0-9]/], ['رمز زي @ # !', /[^A-Za-z0-9]/]];
    const add = () => document.querySelectorAll('input[autocomplete="new-password"], #sPass').forEach(input => {
        const scope = input.closest('form') || document.body;
        if (input.id === 'confirmPassword' || scope.querySelector('[data-pwlist]')) return;
        const min = input.minLength > 0 ? input.minLength : 8;
        const list = document.createElement('ul');
        list.dataset.pwlist = '1';
        list.style.cssText = 'font-size:.8rem;margin:.4rem 0 .8rem;line-height:1.7';
        const items = [[`${min} حروف على الأقل`, { test: v => v.length >= min }], ...RULES];
        const paint = () => list.replaceChildren(...items.map(([t, r]) => {
            const li = document.createElement('li'), ok = r.test(input.value);
            li.textContent = (ok ? '✅ ' : '▫️ ') + t;
            li.style.color = ok ? '#4ade80' : '#94a3b8';
            return li;
        }));
        input.addEventListener('input', paint);
        paint();
        (input.parentElement.querySelector(':scope > button') ? input.parentElement : input).after(list);
    });
    const start = () => { add(); new MutationObserver(add).observe(document.body, { childList: true, subtree: true }); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start, 50)); else setTimeout(start, 50);
})();
