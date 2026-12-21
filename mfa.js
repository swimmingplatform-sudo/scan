// التحقق بخطوتين (TOTP) للموظفين: ربط تطبيق مصادقة (Google/Microsoft Authenticator) وطلب الرمز عند الدخول.
// بيعتمد على المتغير db (Supabase client) المعرّف في admin.js / app.js. نفس الملف في موقعي الإدارة والمسح.
// الشاشات بتستخدم style مباشر (مش كلاسات Tailwind) عشان متحتاجش إعادة بناء الـ CSS.
const MFA_ROLES_REQUIRED = ['founder'];      // المؤسس إجباري دايماً. باقي الرتب بالعلامة mfa_required (بتتفعّل تلقائي للنائب والمشرف العام وتقدر تلغيها)

function mfaEl(tag, css, text) {
    const n = document.createElement(tag);
    if (css) n.style.cssText = css;
    if (text !== undefined) n.textContent = text;
    return n;
}
const mfaDigits = v => String(v || '')
    .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/\D/g, '').slice(0, 6);

// إطار الشاشة: خلفية كاملة + كارت
function mfaScreen(title, intro) {
    const wrap = mfaEl('div', 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:1rem;background:#081b2e;overflow:auto;color:#fff;font-family:Cairo,sans-serif');
    const card = mfaEl('form', 'width:100%;max-width:24rem;background:#0f2740;border:1px solid #1d3a52;border-radius:1.5rem;padding:1.5rem;box-shadow:0 25px 50px -12px rgba(0,0,0,.5)');
    card.append(mfaEl('h1', 'font-size:1.25rem;font-weight:900;margin:0 0 .25rem', title), mfaEl('p', 'font-size:.875rem;color:#8ea6b6;margin:0 0 1rem;line-height:1.6', intro));
    wrap.append(card);
    return { wrap, card };
}
function mfaCodeInput() {
    const i = mfaEl('input', 'width:100%;box-sizing:border-box;background:#081b2e;border:1px solid #3f5a6e;border-radius:.75rem;padding:.75rem;color:#fff;text-align:center;font-size:1.5rem;letter-spacing:.4em;margin-bottom:.75rem;outline:none');
    Object.assign(i, { type: 'text', inputMode: 'numeric', maxLength: 6, autocomplete: 'one-time-code', dir: 'ltr', required: true, placeholder: '000000' });
    i.addEventListener('input', () => { i.value = mfaDigits(i.value); });
    return i;
}
function mfaSignOutBtn() {
    const b = mfaEl('button', 'width:100%;margin-top:.75rem;background:none;border:0;color:#8ea6b6;font-size:.875rem;cursor:pointer', 'تسجيل خروج');
    b.type = 'button';
    b.onclick = async () => { await db.auth.signOut(); location.reload(); };
    return b;
}
const mfaErrBox = () => mfaEl('p', 'display:none;font-size:.875rem;color:#f87171;margin:0 0 .75rem');
function mfaShow(box, text) { box.textContent = text; box.style.display = 'block'; }
function mfaCoralBtn(text) { const b = mfaEl('button', 'width:100%;padding:.7rem', text); b.type = 'submit'; b.className = 'btn-coral'; return b; }

// ---- طلب الرمز (الموظف عنده تطبيق مربوط فعلاً) ----
function mfaChallenge(factorId) {
    return new Promise(resolve => {
        const { wrap, card } = mfaScreen('التحقق بخطوتين', 'افتح تطبيق المصادقة على تليفونك واكتب الرمز الحالي (6 أرقام).');
        const code = mfaCodeInput(), err = mfaErrBox(), go = mfaCoralBtn('تأكيد');
        card.append(code, err, go, mfaSignOutBtn());
        card.addEventListener('submit', async e => {
            e.preventDefault();
            err.style.display = 'none';
            if (code.value.length !== 6) return mfaShow(err, 'الرمز 6 أرقام.');
            go.disabled = true;
            const { error } = await db.auth.mfa.challengeAndVerify({ factorId, code: code.value });
            go.disabled = false;
            if (error) {
                console.error('mfa verify error:', error);
                code.value = '';
                return mfaShow(err, error.status === 429 ? 'محاولات كتير. استنى شوية.' : 'الرمز غير صحيح أو انتهت صلاحيته. اكتب الرمز الحالي من التطبيق.');
            }
            wrap.remove();
            resolve(true);
        });
        document.body.append(wrap);
        code.focus();
    });
}

// ---- ربط التطبيق لأول مرة (إجباري للإدارة) ----
async function mfaEnroll() {
    // أي محاولة ربط قديمة ما اتكمّلتش بنشيلها الأول
    const lf = await db.auth.mfa.listFactors();
    for (const f of ((lf.data && lf.data.all) || [])) {
        if (f.status === 'unverified') await db.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error } = await db.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'swim-' + Date.now().toString(36), issuer: 'Swim Academy' });
    if (error || !data || !data.totp) { console.error('mfa enroll error:', error); return false; }

    return new Promise(resolve => {
        const { wrap, card } = mfaScreen('فعّل التحقق بخطوتين', 'الحساب ده محتاج تطبيق مصادقة. افتح Google Authenticator أو Microsoft Authenticator، واختار إضافة حساب، وامسح الكود ده.');
        const qr = mfaEl('div', 'background:#fff;border-radius:1rem;padding:.5rem;width:12rem;height:12rem;margin:0 auto .75rem;box-sizing:content-box');
        const img = mfaEl('img', 'width:100%;height:100%;display:block'); img.alt = 'QR'; img.src = data.totp.qr_code; qr.append(img);
        const sec = mfaEl('p', 'font-size:.75rem;color:#8ea6b6;text-align:center;margin:0 0 .25rem', 'مش قادر تمسح؟ اكتب المفتاح ده في التطبيق يدوياً، واحتفظ بنسخة منه في مكان آمن:');
        const secVal = mfaEl('p', 'font-family:monospace;font-size:.85rem;text-align:center;word-break:break-all;user-select:all;margin:0 0 .75rem;color:#8eeae6', data.totp.secret); secVal.dir = 'ltr';
        const code = mfaCodeInput(), err = mfaErrBox(), go = mfaCoralBtn('تأكيد وتفعيل');
        card.append(qr, sec, secVal, mfaEl('p', 'font-size:.875rem;margin:0 0 .5rem', 'بعد المسح اكتب الرمز اللي ظهر في التطبيق:'), code, err, go, mfaSignOutBtn());
        card.addEventListener('submit', async e => {
            e.preventDefault();
            err.style.display = 'none';
            if (code.value.length !== 6) return mfaShow(err, 'الرمز 6 أرقام.');
            go.disabled = true;
            const { error: ve } = await db.auth.mfa.challengeAndVerify({ factorId: data.id, code: code.value });
            go.disabled = false;
            if (ve) {
                console.error('mfa enroll verify error:', ve);
                code.value = '';
                return mfaShow(err, 'الرمز غير صحيح. اتأكد إنك مسحت الكود وإن ساعة التليفون مظبوطة تلقائي.');
            }
            wrap.remove();
            resolve(true);
        });
        document.body.append(wrap);
        code.focus();
    });
}

// ---- البوابة: بترجع true لو الجلسة مسموح لها تكمّل، false لو فشل أو الموظف رفض ----
async function mfaGate({ required = false } = {}) {
    const { data: lvl, error } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error || !lvl) { console.error('mfa level error:', error); return false; }
    if (lvl.currentLevel === 'aal2') return true;                 // اتحقق منه في الجلسة دي
    if (lvl.nextLevel === 'aal2') {                               // عنده تطبيق مربوط: لازم الرمز
        const { data: lf, error: e2 } = await db.auth.mfa.listFactors();
        const f = lf && lf.totp && lf.totp[0];
        if (e2 || !f) { console.error('mfa factors error:', e2); return false; }
        return mfaChallenge(f.id);
    }
    if (required) return mfaEnroll();                             // مفيش تطبيق وإجباري: يربطه الأول
    return true;
}
