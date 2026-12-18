        // ===== 🔖 رقم إصدار النسخة الشغالة =====
        // بيتقرأ تلقائيًا من رقم ?v= في رابط app.js داخل Restaevents.html، فبيتغير لوحده مع كل رفع (مفيش رقم تاني لازم يتغير بالإيد).
        const APP_VERSION = (function () {
            try {
                let src = document.currentScript && document.currentScript.src;
                if (!src) {
                    const sc = Array.prototype.slice.call(document.scripts).filter(s => /app\.js(\?|$)/.test(s.src || ''));
                    src = sc.length ? sc[sc.length - 1].src : '';
                }
                const m = /[?&]v=([^&#]+)/.exec(src || '');
                return m ? decodeURIComponent(m[1]) : '';
            } catch (e) { return ''; }
        })();
        function getStylesVersion() {
            try {
                const l = document.querySelector('link[rel="stylesheet"][href*="styles.css"]');
                const m = l && /[?&]v=([^&#]+)/.exec(l.getAttribute('href') || '');
                return m ? decodeURIComponent(m[1]) : '';
            } catch (e) { return ''; }
        }
        // 20261119a → "19/11/2026 — تعديل a"
        function prettyAppVersion(v) {
            const m = /^(\d{4})(\d{2})(\d{2})([a-z0-9]*)$/i.exec(v || '');
            return m ? (m[3] + '/' + m[2] + '/' + m[1] + (m[4] ? ' — تعديل ' + m[4] : '')) : '';
        }

        // ===== 🌙 الوضع الداكن (Dark Mode) =====
        // تطبيق الوضع المحفوظ فوراً قبل أي كود آخر. الافتراضي: الوضع الفاتح كما كان.
        (function applySavedTheme() {
            try { if (localStorage.getItem('hotel_theme') === 'dark') document.documentElement.classList.add('dark'); } catch (e) {}
        })();
        function isDarkMode() { return document.documentElement.classList.contains('dark'); }
        function toggleTheme() {
            const dark = !isDarkMode();
            document.documentElement.classList.toggle('dark', dark);
            try { localStorage.setItem('hotel_theme', dark ? 'dark' : 'light'); } catch (e) {}
            // إعادة رسم الهيدر لتحديث أيقونة/نص الزر
            const app = document.getElementById('app');
            if (app && app.innerHTML.trim() && typeof render === 'function') render();
        }
        // ===== نهاية الوضع الداكن =====

        // --- Configuration ---
        // تم الانتقال من Google Apps Script + Google Sheets إلى Firebase Realtime Database
        // كل منطق المزامنة، الـ opsVersion، الإشعارات... إلخ باقٍ كما هو تماماً،
        // تم فقط استبدال طبقة الاتصال بالسحابة.
        const firebaseConfig = {
            apiKey: "AIzaSyDHjNvsMszkSaMFcbyP9oBKtMtT5x8Z5EE",
            authDomain: "restaevents-eeffb.firebaseapp.com",
            databaseURL: "https://restaevents-eeffb-default-rtdb.europe-west1.firebasedatabase.app",
            projectId: "restaevents-eeffb",
            storageBucket: "restaevents-eeffb.firebasestorage.app",
            messagingSenderId: "689779466978",
            appId: "1:689779466978:web:c9eff234c04df512fc34bb",
            measurementId: "G-FLWHW5PY98"
        };
        firebase.initializeApp(firebaseConfig);
        const db = firebase.database();
        const storage = firebase.storage();
        const auth = firebase.auth();   // Firebase Authentication (بديل تسجيل الدخول القديم المخزّن في قاعدة البيانات)
        auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(() => {});
        // وعد يتحقق عند استرجاع جلسة الدخول المحفوظة على الجهاز (أول استجابة من Firebase Auth)
        const authReadyPromise = new Promise(resolve => {
            const unsub = auth.onAuthStateChanged(u => { unsub(); resolve(u); });
        });
        // مفتاح البريد داخل قاعدة البيانات (Firebase لا يقبل النقطة في أسماء المفاتيح) — لازم يطابق قواعد الأمان
        function emailKey(email) { return String(email || '').trim().toLowerCase().replace(/\./g, ','); }
        const CLOUD_ENABLED = true; // Firebase مفعّل دائماً (بديل عن فحص وجود رابط GAS القديم)

        // ─── مؤشر اتصال Firebase في الهيدر: أخضر متصل / أصفر شغل جاري (مزامنة أو تغييرات لسه ما اترفعتش) / أحمر منقطع ───
        function getFbStatus() {
            if (_isOffline()) return { c: '#ef4444', t: 'غير متصل بـ Firebase — التعديلات هتتحفظ على الجهاز وتترفع لما النت يرجع', pulse: false };
            let pending = false;
            try { pending = !!(state && (state.isSyncing || (state.bookings || []).some(b => b._isDirty) || (state.pendingDeletions || []).length)); } catch (e) {}
            if (pending) return { c: '#f59e0b', t: 'متصل — في تغييرات جاري رفعها / مزامنة شغالة', pulse: true };
            return { c: '#22c55e', t: 'متصل بـ Firebase — كل البيانات متزامنة (اضغط لمزامنة يدوية)', pulse: false };
        }
        function updateFbStatusDot() {
            const dot = document.getElementById('fbStatusDot');
            if (!dot) return;
            const st = getFbStatus();
            dot.style.background = st.c;
            dot.style.boxShadow = '0 0 0 2px rgba(255,255,255,.85), 0 0 8px ' + st.c;
            dot.classList.toggle('animate-pulse-soft', st.pulse);
            if (dot.parentElement) dot.parentElement.title = st.t;
        }
        function onFbDotClick() {
            if (_isOffline()) { showToast('غير متصل بـ Firebase حاليًا', 'error'); return; }
            syncToCloud();
        }
        setInterval(updateFbStatusDot, 2000);
        // آخر قيمة معروفة لـ meta/updatedAt — تُستخدم في الاشتراك اللحظي لتفادي إعادة
        // مزامنة غير ضرورية عندما يكون التغيير صادراً من كتابتنا نحن أنفسنا
        let _lastKnownUpdatedAt = null;

        // حالة اتصال Firebase الفعلية (null = لسه مش معروفة). بنستخدمها لمنع حفظ الحجوزات وقت انقطاع الإنترنت،
        // لأن Firebase بيحتفظ بالكتابات المعلّقة ويرفعها لما النت يرجع، واحنا مش عايزين ده.
        let _fbConnected = null;
        try { db.ref('.info/connected').on('value', (snap) => { _fbConnected = snap.val() === true; updateConnBanner(); updateFbStatusDot(); }); } catch (e) {}

        // شريط تحذير أحمر أعلى الشاشة يظهر لما الاتصال بالإنترنت ينقطع ويختفي لما يرجع
        let _connBannerTimer = null;
        let _connWasOffline = false;
        // فحص نشط للإنترنت على الكمبيوتر فقط (الموبايل نظام التشغيل بيبلّغ لحظيًا). بيجرب الوصول لسيرفر Firebase نفسه بطلب HTTP عادي
        // (مش عن طريق SDK ومش بيلمس المزامنة)، لو فشل مرتين ورا بعض نعتبر الاتصال مقطوع.
        let _pingDown = false;
        function _isOffline() { return navigator.onLine === false || _fbConnected === false || _pingDown; }
        (function startDesktopPing() {
            try {
                const ua = navigator.userAgent || '';
                if (/Android|iPhone|iPad|iPod|Mobile|;\s*wv\)/i.test(ua)) return;
                const url = (firebase.app().options.databaseURL || '').replace(/\/$/, '') + '/.json?shallow=true';
                if (url.indexOf('http') !== 0) return;
                let fails = 0;
                const INTERVAL = 5000, TIMEOUT = 4000;
                async function ping() {
                    if (document.hidden) return;
                    let ok = false;
                    const ctrl = new AbortController();
                    const to = setTimeout(() => ctrl.abort(), TIMEOUT);
                    try {
                        // no-cors: أي رد (حتى 401 من قواعد القراءة) معناه إن السيرفر وصلناله
                        await fetch(url + '&_=' + Date.now(), { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal });
                        ok = true;
                    } catch (e) { ok = false; }
                    clearTimeout(to);
                    fails = ok ? 0 : fails + 1;
                    const down = fails >= 2;
                    if (down !== _pingDown) { _pingDown = down; updateConnBanner(); }
                }
                setInterval(ping, INTERVAL);
                document.addEventListener('visibilitychange', () => { if (!document.hidden) ping(); });
            } catch (e) { /* الفحص اختياري */ }
        })();
        function updateConnBanner() {
            let bar = document.getElementById('connLostBanner');
            try { document.body.classList.toggle('is-offline', _isOffline()); } catch (e) {} // تبهيت أزرار الحفظ أثناء الانقطاع (عرض فقط)
            if (_isOffline()) {
                if (_connBannerTimer || (bar && bar.style.display !== 'none')) return;
                // تأخير بسيط عشان ما يظهرش مع أي رجّة لحظية في الشبكة
                _connBannerTimer = setTimeout(() => {
                    _connBannerTimer = null;
                    if (!_isOffline() || !state.isLoggedIn) return;
                    if (!bar) {
                        bar = document.createElement('div');
                        bar.id = 'connLostBanner';
                        bar.setAttribute('role', 'alert');
                        bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:#B91C1C;color:#fff;'
                            + 'text-align:center;font-weight:800;font-size:14px;line-height:1.6;direction:rtl;'
                            + 'padding:calc(env(safe-area-inset-top,0px) + 8px) 12px 8px;box-shadow:0 2px 10px rgba(0,0,0,.3);';
                        bar.textContent = '⚠️ انقطع الاتصال بالإنترنت — لن يتم حفظ أي حجز لحين عودة الاتصال';
                        document.body.appendChild(bar);
                    }
                    bar.style.display = 'block';
                    _connWasOffline = true;
                }, 2000);
            } else {
                if (_connBannerTimer) { clearTimeout(_connBannerTimer); _connBannerTimer = null; }
                if (bar) bar.style.display = 'none';
                if (_connWasOffline) {
                    _connWasOffline = false;
                    try { showToast('تم استعادة الاتصال بالإنترنت', 'success'); } catch (e) {}
                }
            }
        }
        window.addEventListener('offline', updateConnBanner);
        window.addEventListener('online', updateConnBanner);
        // حماية: لو الجلسة انتهت (تسجيل خروج تلقائي) والنافذة لسه مفتوحة، ما نحفظش حجز من غير صاحب
        function ensureSignedInForSave() {
            if (!isGuest() && !state.currentUserEmail) {
                alert('انتهت الجلسة — لم يتم حفظ الحجز.\nسجّل الدخول من جديد ثم أعد إدخال بيانات الحجز.');
                return false;
            }
            return true;
        }
        function ensureOnlineForSave() {
            if (_isOffline()) {
                alert('لا يوجد اتصال بالإنترنت — لم يتم حفظ الحجز.\nتأكد من الاتصال ثم أعد المحاولة (بياناتك لسه موجودة في الشاشة).');
                return false;
            }
            return true;
        }

        const ADMIN_EMAIL = "salama.m@gmail.com";

        // منع تغيير قيمة حقول الأرقام (input type="number") بالخطأ عن طريق سكرول
        // عجلة الماوس أثناء التركيز عليها — الحقول لسه بتتعدل عادي بالكيبورد أو
        // بالأسهم الصغيرة الموجودة في الحقل، وسكرول الصفحة نفسها بيفضل شغال عادي.
        // الحل: مستمع wheel (غير passive) بيتركب فقط على حقل الرقم المتركّز عليه،
        // بيمنع تغيير القيمة وبيسكرول أقرب عنصر قابل للسكرول (جسم المودال) يدويًا.
        (function() {
            function findScrollParent(el) {
                let p = el.parentElement;
                while (p && p !== document.body && p !== document.documentElement) {
                    const oy = getComputedStyle(p).overflowY;
                    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
                    p = p.parentElement;
                }
                return document.scrollingElement || document.documentElement;
            }
            function numberWheel(e) {
                if (e.ctrlKey) return; // زوم
                e.preventDefault();
                const sp = findScrollParent(e.currentTarget);
                let dy = e.deltaY, dx = e.deltaX;
                if (e.deltaMode === 1) { dy *= 16; dx *= 16; }
                else if (e.deltaMode === 2) { dy *= sp.clientHeight; dx *= sp.clientWidth; }
                sp.scrollTop += dy;
                if (dx) sp.scrollLeft += dx;
            }
            document.addEventListener('focusin', function(e) {
                const t = e.target;
                if (t && t.tagName === 'INPUT' && t.type === 'number') t.addEventListener('wheel', numberWheel, { passive: false });
            });
            document.addEventListener('focusout', function(e) {
                const t = e.target;
                if (t && t.tagName === 'INPUT' && t.type === 'number') t.removeEventListener('wheel', numberWheel);
            });
        })();

        // --- إعدادات باقات الأفراح والخطوبة (افتراضية — تُستبدل بإعدادات الأدمن من السحابة إن وُجدت) ---
        const DEFAULT_WEDDING_PACKAGES = [
            { id: 'silver',   name: 'الفضي',     price: 250,  menuItems: [
                'مياه غازية + مياه معدنية',
                'قطعة جاتوة — مينى بيتزا — باتون ساليه',
                'تورتة العروسين ثلاثة أدوار',
            ], menuNotes: '' },
            { id: 'gold',     name: 'الذهبي',    price: 300,  menuItems: [
                'مياه غازية + مياه معدنية',
                '2 قطعة جاتوة — مينى بيتزا — باتون ساليه',
                'تورتة العروسين ثلاثة أدوار',
            ], menuNotes: '' },
            { id: 'diamond',  name: 'الماسي',    price: 400,  menuItems: [
                'مياه غازية + مياه معدنية',
                'ساندويتش دجاج — باتون ساليه — مينى بيتزا — قطعة جاتوة',
                'تورتة العروسين ثلاثة أدوار',
            ], menuNotes: '' },
            { id: 'royal',    name: 'الملكي',    price: 550,  menuItems: [
                'مياه غازية + مياه معدنية',
                '2 ساندويتش دجاج + كفتة — باتون ساليه — مينى بيتزا — قطعة جاتوة',
                'تورتة العروسين خمسة أدوار',
            ], menuNotes: '' },
            { id: 'elegance', name: 'إليجانس',   price: 1000, menuItems: [
                'مياه غازية + مياه معدنية',
                'طبق سلاطات مشكلة',
                'مشويات مشكلة: كفتة — دجاج — ستيك مع أرز شرقى',
                'قطعتا جاتوة',
                'تورتة العروسين خمسة أدوار',
            ], menuNotes: '' },
            { id: 'prestige', name: 'بريستيج',   price: 1300, menuItems: [
                'مياه غازية + مياه معدنية',
                'بوفيه سلطات + لحوم باردة',
                'داندى روستو لكل 50 فرد',
                'جولاش باللحمة — لازانيا باللحمة المفرومة',
                'دجاج مشوى بالأعشاب — كباب حلة',
                'أرز بالخلطة — خضروات سوتيه مشكلة',
                'حلويات شرقية وغربية',
                'تورتة العروسين خمسة أدوار',
            ], menuNotes: '' },
        ];
        const DEFAULT_WEDDING_EXTRAS = [
            { key: 'dj',    name: 'دي جي',        value: 2000, perGuest: false },
            { key: 'decor', name: 'كوشة + مدخل للقاعة + الدانس فلور + عارضة ليزر', value: 6000, perGuest: false },
            { key: 'rooms', name: 'غرفتان',       value: 6000, perGuest: false },
            { key: 'video', name: 'ميكسر مع 2 كاميرا HD + كاميرا كرين + شاشة عرض', value: 5200, perGuest: false },
            { key: 'chair', name: 'كرسي ديكور',   value: 30,   perGuest: true  },
        ];
        // Set Menus (منيوهات جاهزة للمناسبات الخاصة والمؤتمرات) — محفوظة داخل weddingSettings.setMenus
        // عشان تتزامن مع نفس مسار السحابة (نفس صلاحيات الأدمن) من غير ما نحتاج تعديل قواعد Firebase.
        function getSetMenus() {
            const s = state.weddingSettings && state.weddingSettings.setMenus;
            return Array.isArray(s) ? s : [];
        }
        function setMenuOptionsHtml(selectedId) {
            return '<option value="">Set menu</option>' + getSetMenus().map(s =>
                `<option value="${escapeHtml(s.id)}" ${selectedId === s.id ? 'selected' : ''}>${escapeHtml(s.name)} — ${fmtEGP(s.price)}/فرد</option>`
            ).join('');
        }
        // Coffee Breaks — محفوظة داخل weddingSettings.coffeeBreaks (نفس مسار Set Menus)
        function getCoffeeBreaks() {
            const s = state.weddingSettings && state.weddingSettings.coffeeBreaks;
            return Array.isArray(s) ? s : [];
        }
        function coffeeBreakOptionsHtml(selectedId) {
            return '<option value="">Coffee break</option>' + getCoffeeBreaks().map(s =>
                `<option value="${escapeHtml(s.id)}" ${selectedId === s.id ? 'selected' : ''}>${escapeHtml(s.name)} — ${fmtEGP(s.price)}/فرد</option>`
            ).join('');
        }
        function fmtEGP(n) {
            const v = Math.round(Number(n) || 0);
            return v.toLocaleString('en-US') + ' جنيه';
        }

        // ─── تحويل أيقونات lucide داخل نطاق محدد فقط ─────────────────────────────
        // lucide.createIcons() (نسخة 0.344) تمسح الصفحة كلها وتعيد بناء كل أيقونة حتى
        // المحوّلة بالفعل (لأن الـ SVG الناتج يحتفظ بـ data-lucide)، وده كان بيبطّئ فتح
        // وتعديل فورم الحجز خصوصاً الأفراح والمناسبات. هذه الدالة تحوّل فقط عناصر
        // <i data-lucide> الجديدة غير المحوّلة داخل العنصر (أو الـ id) الممرَّر.
        function refreshIcons(root) {
            if (typeof lucide === 'undefined') return;
            const scope = (typeof root === 'string' ? document.getElementById(root) : root) || document;
            const pending = scope.querySelectorAll('[data-lucide]:not(svg)');
            if (!pending.length) return;
            // احتياط: لو المكتبة لا توفر icons/createElement نرجع للسلوك القديم
            if (!lucide.icons || typeof lucide.createElement !== 'function') { lucide.createIcons(); return; }
            pending.forEach(el => {
                if (!el.parentNode) return;
                const name = el.getAttribute('data-lucide');
                const pascal = name.replace(/(\w)(\w*)(_|-|\s*)/g, (g0, g1, g2) => g1.toUpperCase() + g2.toLowerCase());
                const iconNode = lucide.icons[pascal];
                if (!iconNode) return;
                const elAttrs = {};
                Array.from(el.attributes).forEach(a => { elAttrs[a.name] = a.value; });
                const cls = ['lucide', 'lucide-' + name].concat((elAttrs['class'] || '').split(' '))
                    .map(s => s.trim()).filter(Boolean).filter((v, i, arr) => arr.indexOf(v) === i).join(' ');
                const merged = Object.assign({}, iconNode[1], { 'data-lucide': name }, elAttrs, { 'class': cls });
                el.parentNode.replaceChild(lucide.createElement([iconNode[0], merged, iconNode[2]]), el);
            });
        }

        // ─── وضع الزائر (مشاهدة فقط) ─────────────────────────────
        const GUEST_EMAIL = "__guest_viewer__";
        function isGuest() { return state.currentUserEmail === GUEST_EMAIL; }

        // ─── الأيام المنصرمة: مغلقة أمام إضافة حجوزات جديدة، ومقفلة أمام التعديل/الحذف/النقل إلا للأدمن ───
        function isPastDateStr(dateStr) {
            if (!dateStr) return false;
            const todayStr = new Date().toISOString().split('T')[0];
            return dateStr < todayStr;
        }

        // ─── أكتر من رقم تليفون للعميل: بيتخزنوا في نفس خانة phone مفصولين بـ " / " ───
        function splitPhones(str) {
            return String(str || '').split(/[\/\n،,؛;|]+/).map(x => x.trim()).filter(Boolean);
        }
        function _bkPhoneRowHtml(v) {
            return `<div class="flex items-center gap-2">
                <input type="tel" class="bk-phone-in flex-1" dir="ltr" style="text-align:right" placeholder="مثال: 01xxxxxxxxx" value="${escapeHtml(v || '')}" oninput="bkPhonesSync()">
                <button type="button" onclick="removeBkPhoneRow(this)" title="حذف الرقم" class="shrink-0 w-8 h-8 flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all">✕</button>
            </div>`;
        }
        function bkPhonesSync() {
            const f = document.getElementById('globalBookingForm');
            if (!f || !f.phone) return;
            f.phone.value = Array.from(document.querySelectorAll('#bkPhoneRows .bk-phone-in')).map(i => i.value.trim()).filter(Boolean).join(' / ');
        }
        function bkPhonesLoad() {
            const f = document.getElementById('globalBookingForm');
            const box = document.getElementById('bkPhoneRows');
            if (!f || !f.phone || !box) return;
            const list = splitPhones(f.phone.value);
            box.innerHTML = (list.length ? list : ['']).map(_bkPhoneRowHtml).join('');
        }
        function addBkPhoneRow() {
            const box = document.getElementById('bkPhoneRows');
            if (!box) return;
            box.insertAdjacentHTML('beforeend', _bkPhoneRowHtml(''));
            const ins = box.querySelectorAll('.bk-phone-in');
            if (ins.length) ins[ins.length - 1].focus();
        }
        function removeBkPhoneRow(btn) {
            const box = document.getElementById('bkPhoneRows');
            const row = btn && btn.parentElement;
            if (!box || !row) return;
            if (box.children.length <= 1) { const i = row.querySelector('input'); if (i) i.value = ''; }
            else row.remove();
            bkPhonesSync();
        }
        document.addEventListener('reset', (e) => {
            if (e.target && e.target.id === 'globalBookingForm') setTimeout(bkPhonesLoad, 0);
        }, true);
        (function () {
            const init = () => bkPhonesLoad();
            if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
        })();

        function getWhatsAppLink(phone) {
            if (!phone) return '';
            let digits = String(splitPhones(phone)[0] || '').replace(/\D/g, '');
            if (!digits) return '';
            if (digits.startsWith('0')) digits = '20' + digits.slice(1);
            else if (!digits.startsWith('20')) digits = '20' + digits;
            return `https://wa.me/${digits}`;
        }

        // ─── أدوات مساعدة للتحويل بين مصفوفات state والعقد في Firebase ────
        function fbValToArray(val) {
            if (!val) return [];
            if (Array.isArray(val)) return val.filter(v => v !== null && v !== undefined);
            return Object.values(val);
        }

        // تعقيم أي نص مُدخَل من المستخدم (اسم شركة، ملاحظات، هاتف، اسم موظف...) قبل
        // إدراجه داخل innerHTML، لمنع حقن كود (Stored XSS) عبر حقول الحجز العادية
        function escapeHtml(str) {
            if (str === null || str === undefined) return '';
            return String(str)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#39;');
        }

        // قراءة لقطة كاملة من البيانات (bookings/logs/users/updatedAt) — بديل GET القديم على CLOUD_URL
        // ملاحظة أمنية: الزائر (Anonymous) لا يقرأ السجلات (logs) — قواعد الأمان تمنعها عنه.
        async function fetchCloudSnapshot() {
            const guest = (typeof isGuest === 'function') && isGuest();
            const [bSnap, lSnap, mSnap] = await Promise.all([
                db.ref('bookings').once('value'),
                guest ? Promise.resolve({ val: () => null }) : db.ref('logs').once('value'),
                db.ref('meta/updatedAt').once('value')
            ]);
            return {
                bookings: fbValToArray(bSnap.val()),
                logs: fbValToArray(lSnap.val()),
                updatedAt: mSnap.val() || null
            };
        }

        // كتابة لقطة كاملة: نستبدل عقدة bookings بالكامل بمصفوفة finalBookings
        // المحسوبة محليًا (وهي أصلًا نتيجة دمج نسخة السيرفر + تعديلاتنا المحلية).
        // ── ليه رجّعنا لل full overwrite بدل التحديث الجزئي (update بمسار مستقل لكل حجز)؟ ──
        // التحديث الجزئي كان بيكتب فقط الحجوزات الـ dirty ويحذف فقط اللي في pendingDeletions،
        // فلو لأي سبب (نسخة قديمة من التطبيق، إرسال مزدوج، أو أي علة توقيت) حجز اتشال محليًا
        // من غير ما يوصل الـ id بتاعه فعليًا لـ pendingDeletions وقت الرفع، كان بيفضل عالق في
        // فايربيز للأبد — مفيش حاجة بتقوله يمسحه — وبيرجع يظهر كحجز مكرر في كل مزامنة تالية.
        // الكتابة الكاملة هنا ذاتية الإصلاح: أي حجز مش موجود في finalBookings بيتشال تلقائيًا
        // من فايربيز لأن set() بيستبدل العقدة بالكامل، فمفيش نسخ قديمة ممكن تفضل عالقة.
        async function pushCloudSnapshot(finalBookings, finalLogs) {
            const now = new Date().toISOString();
            const prevKnown = _lastKnownUpdatedAt;
            // لازم قبل الكتابة: فايربيز بيطلق الـ listener محلياً أثناء set() قبل ما await يخلص،
            // فلو اتسجّلت بعدها الصدى كان بيتعامل كتحديث خارجي ويعمل مزامنة وريفرش زيادة
            _lastKnownUpdatedAt = now;
            try {
                await Promise.all([
                    db.ref('bookings').set(finalBookings),
                    db.ref('logs').set(finalLogs),
                    db.ref('meta/updatedAt').set(now)
                ]);
            } catch (e) {
                _lastKnownUpdatedAt = prevKnown;
                throw e;
            }
            return now;
        }

        // ─── تسجيل الحجوزات المحذوفة في عقدة منفصلة (بديل شيت الحذف المنفصل) ────
        function logDeletedBookingToCloud(booking, deleteType) {
            const hallName = (findHall(booking.hallId) || {}).name || booking.hallName || '';

            const payload = {
                bookingId:   booking.id,
                groupId:     booking.groupId || '',
                deleteType:  deleteType, // 'يوم واحد' أو 'الحجز بالكامل'
                companyName: booking.companyName || '',
                phone:       booking.phone || '',
                hallName:    hallName,
                startDate:   booking.startDate || '',
                endDate:     booking.endDate || '',
                startTime:   booking.startTime || '',
                endTime:     booking.endTime || '',
                notes:       booking.notes || '',
                deletedBy:   state.currentUserEmail || '',
                deletedAt:   new Date().toISOString()
            };

            try {
                db.ref('deletedBookings').push(payload).catch(() => {});
            } catch (e) {
                // نتجاهل أي خطأ هنا حتى لا يعطّل عملية الحذف الأساسية
            }
        }

        // ─── سجل التعديلات: بيسجّل كان إيه وبقى إيه ومين عدّل (عقدة editedBookings في Firebase) ───
        const EDIT_EVENT_LABELS = { normal: 'عادي', wedding: 'فرح', other: 'أخرى', photoshoot: 'فوتوسيشن' };

        function _editFmtDate(d) { return d ? String(d).split('-').reverse().join('/') : ''; }
        function _editHallName(day) { return (findHall(day.hallId) || {}).name || day.hallName || ''; }

        // بيقارن حالة الحجز (كل أيامه) قبل وبعد، ويرجّع قايمة بالحقول اللي اتغيّرت
        function computeBookingChanges(oldDays, newDays) {
            const byDate = arr => (arr || []).slice().sort((x, y) => String(x.startDate || '').localeCompare(String(y.startDate || '')));
            const o = byDate(oldDays), n = byDate(newDays);
            if (!o.length || !n.length) return [];
            const a = o[0], b = n[0];
            const changes = [];
            const show = v => (v === null || v === undefined || String(v).trim() === '') ? '—' : String(v).trim();
            const push = (label, before, after, money) => {
                const bs = show(before), af = show(after);
                if (bs !== af) changes.push({ label: label, before: bs, after: af, money: !!money });
            };
            const range = days => {
                const ds = days.map(d => d.startDate).filter(Boolean);
                if (!ds.length) return '';
                const f = _editFmtDate(ds[0]), l = _editFmtDate(ds[ds.length - 1]);
                return f === l ? f : f + ' إلى ' + l;
            };
            const tm = d => (d.startTime || d.endTime) ? ((d.startTime || '—') + ' - ' + (d.endTime || '—')) : '';

            push('اسم الشركة', a.companyName, b.companyName);
            push('القاعة', _editHallName(a), _editHallName(b));
            push('التاريخ', range(o), range(n));
            push('الوقت', tm(a), tm(b));
            push('الهاتف', a.phone, b.phone);
            push('القائم بالحجز', a.employee, b.employee);
            push('الملاحظات', a.notes, b.notes);
            push('نوع المناسبة', EDIT_EVENT_LABELS[a.eventType || 'normal'] || a.eventType, EDIT_EVENT_LABELS[b.eventType || 'normal'] || b.eventType);
            push('الروابط', getBookingLinks(a).join(' ، '), getBookingLinks(b).join(' ، '));
            push('عدد الصور', (a.images || []).length, (b.images || []).length);

            // فوتوسيشن
            const pa = a.photoshoot || {}, pb = b.photoshoot || {};
            push('سعر الفوتوسيشن', pa.price, pb.price, true);
            push('المدفوع', pa.paid, pb.paid, true);
            push('الغرفة', pa.room, pb.room);

            // فرح
            if (a.wedding || b.wedding) {
                const x = a.wedding || {}, y = b.wedding || {};
                const ex = w => (w.extras || []).filter(e => e && e.active).map(e => e.name || e.key).join(' ، ');
                push('الباقة', x.packageName, y.packageName);
                push('عدد الأفراد', x.guests, y.guests);
                push('سعر الفرد', x.pricePerPerson, y.pricePerPerson, true);
                push('الإضافات', ex(x), ex(y));
                push('إجمالي الفرح', x.total, y.total, true);
                push('المدفوع (فرح)', x.paidTotal, y.paidTotal, true);
                push('قائمة الطعام', (x.menuItems || []).join(' ، '), (y.menuItems || []).join(' ، '));
                push('ملاحظات المنيو', x.menuNotes, y.menuNotes);
            }

            // مناسبة أخرى (منيو/معدات/دفعات): بنسجّل إنها اتعدّلت بدون تفاصيل
            const jo = v => JSON.stringify(v || null);
            if (jo(a.otherMenu) !== jo(b.otherMenu)) {
                changes.push({ label: 'المنيو / المعدات / الدفعات', before: '', after: '', summary: 'تم التعديل', money: true });
            }
            return changes;
        }

        function logEditedBookingToCloud(oldDays, newDays, editType) {
            try {
                const changes = computeBookingChanges(oldDays, newDays);
                if (!changes.length) return;
                const nd = (newDays || []).slice().sort((x, y) => String(x.startDate || '').localeCompare(String(y.startDate || '')));
                const first = nd[0], last = nd[nd.length - 1];
                const payload = {
                    editType:    editType || 'تعديل',
                    bookingId:   first.id || '',
                    groupId:     first.groupId || '',
                    companyName: first.companyName || '',
                    hallName:    _editHallName(first),
                    startDate:   first.startDate || '',
                    endDate:     last.startDate || '',
                    hidden:      !!first.detailsHidden,
                    changes:     changes,
                    editedBy:    state.currentUserEmail || '',
                    editedAt:    new Date().toISOString()
                };
                db.ref('editedBookings').push(JSON.parse(JSON.stringify(payload))).catch(() => {});
            } catch (e) {
                // نتجاهل أي خطأ هنا حتى لا يعطّل عملية التعديل الأساسية
            }
        }

        async function toggleEditedBookingsModal() {
            const modal = document.getElementById('editedBookingsModal');
            if (!modal) return;
            if (modal.classList.contains('hidden')) {
                modal.classList.remove('hidden');
                if (typeof lucide !== "undefined") refreshIcons();
                await loadEditedBookings();
            } else {
                modal.classList.add('hidden');
            }
        }

        async function loadEditedBookings() {
            const box = document.getElementById('editedBookingsList');
            if (!box) return;
            box.innerHTML = '<div class="text-center py-12 text-slate-400 font-bold">جاري تحميل سجل التعديلات...</div>';
            let records = [];
            let failed = false;
            try {
                if (CLOUD_ENABLED) {
                    const snap = await db.ref('editedBookings').limitToLast(300).once('value');
                    const val = snap.val() || {};
                    records = Object.entries(val).map(([key, r]) => Object.assign({ key: key }, r));
                }
            } catch (e) {
                failed = true;
            }
            if (failed) {
                box.innerHTML = '<div class="text-center py-12 text-red-500 font-bold">تعذّر تحميل سجل التعديلات. تأكد من صلاحيات القراءة لعقدة editedBookings في قواعد Firebase.</div>';
                return;
            }
            records.sort((x, y) => String(y.editedAt || '').localeCompare(String(x.editedAt || '')));
            window._allEditedBookings = records;
            const s = document.getElementById('editedBookingsSearchInput');
            if (s) s.value = '';
            renderEditedBookings(records);
        }

        function renderEditedBookings(records) {
            const box = document.getElementById('editedBookingsList');
            const badge = document.getElementById('editedBookingsCountBadge');
            if (!box) return;
            if (badge) badge.textContent = records.length + ' تعديل';
            const isAdminUser = state.currentUserEmail === ADMIN_EMAIL;

            if (!records.length) {
                box.innerHTML = '<div class="text-center py-16 text-slate-400 font-bold">لا توجد تعديلات مسجّلة حتى الآن</div>';
                return;
            }

            box.innerHTML = records.map(r => {
                let tsDate = '—', tsTime = '';
                if (r.editedAt) {
                    try {
                        const d = new Date(r.editedAt);
                        tsDate = d.toLocaleDateString('ar-EG', { year: 'numeric', month: '2-digit', day: '2-digit' });
                        tsTime = d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
                    } catch (e) { /* تجاهل */ }
                }
                const dateRange = r.startDate
                    ? (r.endDate && r.endDate !== r.startDate ? _editFmtDate(r.startDate) + ' ← ' + _editFmtDate(r.endDate) : _editFmtDate(r.startDate))
                    : '—';
                const isMove = r.editType === 'نقل';
                const typeColor = isMove ? 'bg-sky-100 text-sky-700 border border-sky-200' : 'bg-amber-100 text-amber-700 border border-amber-200';
                const changes = Array.isArray(r.changes) ? r.changes : [];

                let rows;
                if (r.hidden && !isAdminUser) {
                    rows = '<div class="text-xs font-bold text-slate-400 px-1 py-2">تفاصيل هذا الحجز مخفية (للأدمن فقط)</div>';
                } else {
                    rows = changes.map(c => {
                        const label = '<div class="text-[11px] font-black text-slate-500 mb-1">' + escapeHtml(c.label || '') + '</div>';
                        let body;
                        if (c.money && !isAdminUser) {
                            body = '<div class="text-xs font-bold text-slate-400">تم التعديل (القيم للأدمن فقط)</div>';
                        } else if (c.summary) {
                            body = '<div class="text-xs font-bold text-slate-700">' + escapeHtml(c.summary) + '</div>';
                        } else {
                            body = '<div class="flex flex-col gap-1 text-xs">'
                                + '<div class="flex items-start gap-2"><span class="shrink-0 font-black text-red-500 w-10">كان</span><span class="font-bold text-slate-500 line-through break-words min-w-0">' + escapeHtml(c.before) + '</span></div>'
                                + '<div class="flex items-start gap-2"><span class="shrink-0 font-black text-emerald-600 w-10">بقى</span><span class="font-black text-slate-800 break-words min-w-0">' + escapeHtml(c.after) + '</span></div>'
                                + '</div>';
                        }
                        return '<div class="bg-slate-50 rounded-xl px-3 py-2">' + label + body + '</div>';
                    }).join('');
                }

                const delBtn = isAdminUser
                    ? '<button onclick="deleteEditedBookingRecord(\'' + escapeHtml(r.key) + '\')" class="w-8 h-8 inline-flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all shrink-0" title="حذف هذا السجل"><i data-lucide="trash-2" class="w-4 h-4"></i></button>'
                    : '';

                return '<div class="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm" style="border-right: 4px solid #A88A45;">'
                    + '<div class="flex items-start justify-between gap-2">'
                    +   '<div class="min-w-0"><div class="font-black text-[#6E1418] text-sm leading-snug break-words">' + escapeHtml(r.companyName || '—') + '</div>'
                    +   '<div class="text-[11px] font-bold text-slate-400 mt-0.5">' + escapeHtml(r.hallName || '') + (r.hallName ? ' • ' : '') + dateRange + '</div></div>'
                    +   '<span class="inline-flex items-center gap-1 text-[11px] font-black px-2.5 py-1 rounded-lg shrink-0 ' + typeColor + '">' + escapeHtml(r.editType || 'تعديل') + '</span>'
                    + '</div>'
                    + '<div class="mt-3 grid grid-cols-1 md:grid-cols-2 gap-2">' + rows + '</div>'
                    + '<div class="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">'
                    +   '<div class="flex items-center gap-2 min-w-0">'
                    +     '<div class="w-6 h-6 rounded-full bg-slate-100 flex items-center justify-center shrink-0 text-slate-500 font-black text-[11px] border border-slate-200">' + escapeHtml(r.editedBy ? r.editedBy.charAt(0).toUpperCase() : '?') + '</div>'
                    +     '<div class="min-w-0"><div class="text-[11px] font-bold text-slate-600 truncate" dir="ltr" style="text-align:right;">' + escapeHtml(r.editedBy || '—') + '</div>'
                    +     '<div class="text-[10px] text-slate-400 font-medium">' + tsDate + ' ' + tsTime + '</div></div>'
                    +   '</div>' + delBtn
                    + '</div></div>';
            }).join('');
            if (typeof lucide !== "undefined") refreshIcons();
        }

        function filterEditedBookings() {
            const q = (document.getElementById('editedBookingsSearchInput').value || '').trim().toLowerCase();
            if (!window._allEditedBookings) return;
            const list = !q ? window._allEditedBookings : window._allEditedBookings.filter(r => {
                const hay = [r.companyName, r.hallName, r.editedBy, r.editType]
                    .concat((r.changes || []).map(c => [c.label, c.before, c.after].join(' ')))
                    .join(' ').toLowerCase();
                return hay.includes(q);
            });
            renderEditedBookings(list);
        }

        async function deleteEditedBookingRecord(key) {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            if (!confirm('حذف هذا السجل نهائياً؟')) return;
            try {
                await db.ref('editedBookings/' + key).remove();
                if (window._allEditedBookings) window._allEditedBookings = window._allEditedBookings.filter(r => r.key !== key);
                filterEditedBookings();
            } catch (e) {
                alert('تعذّر حذف السجل');
            }
        }

        // ─── Default Employee Name Based on Logged-in User ────────────────
        const DEFAULT_EMPLOYEE_BY_EMAIL = {
            "salama.m@gmail.com": "محمد عبد السلام",
            "rihan@gmail.com": "علاء شحاته"
        };
        // اسم الموظف من الإيميل: الجدول أولاً، وإلا الجزء اللي قبل @ بشكل منسّق (marwa → Marwa)
        function _nameFromEmail(email) {
            const e = String(email || '').toLowerCase().trim();
            if (!e) return '';
            if (DEFAULT_EMPLOYEE_BY_EMAIL[e]) return DEFAULT_EMPLOYEE_BY_EMAIL[e];
            return e.split('@')[0].replace(/[._\-]+/g, ' ').trim()
                .replace(/\b[a-z]/g, c => c.toUpperCase());
        }
        function getDefaultEmployeeName() {
            return _nameFromEmail(state.currentUserEmail);
        }
        // للعرض فقط: اسم الموظف المسجّل، وللحجوزات القديمة الفاضية اسم من أنشأ الحجز
        function _empName(b) {
            return (b && b.employee) || (b && _nameFromEmail(b.createdBy)) || '';
        }

        // Colors for JS Injection
        const COLOR_RED = '#6E1418';
        const COLOR_GOLD = '#A88A45';

        const HALL_COLOR_PRESETS = {
            blue:   { color: 'bg-blue-50 text-blue-700',     border: 'border-blue-400',   dot: '#3b82f6', label: 'أزرق' },
            red:    { color: 'bg-red-50 text-red-700',       border: 'border-red-400',    dot: '#ef4444', label: 'أحمر' },
            green:  { color: 'bg-green-50 text-green-700',   border: 'border-green-400',  dot: '#22c55e', label: 'أخضر' },
            purple: { color: 'bg-purple-50 text-purple-700', border: 'border-purple-400', dot: '#a855f7', label: 'بنفسجي' },
            cyan:   { color: 'bg-cyan-50 text-cyan-700',     border: 'border-cyan-400',   dot: '#06b6d4', label: 'سماوي' },
            amber:  { color: 'bg-amber-50 text-amber-700',   border: 'border-amber-400',  dot: '#f59e0b', label: 'كهرماني' },
            pink:   { color: 'bg-pink-50 text-pink-700',     border: 'border-pink-400',   dot: '#ec4899', label: 'وردي' },
            indigo: { color: 'bg-indigo-50 text-indigo-700', border: 'border-indigo-400', dot: '#6366f1', label: 'نيلي' },
            teal:   { color: 'bg-teal-50 text-teal-700',     border: 'border-teal-400',   dot: '#14b8a6', label: 'تركواز' },
            orange: { color: 'bg-orange-50 text-orange-700', border: 'border-orange-400', dot: '#f97316', label: 'برتقالي' },
        };
        const DEFAULT_HALLS = [
            { id: 'yacht', name: 'قاعة اليخت', icon: 'ship', colorKey: 'blue' },
            { id: 'italian', name: 'القاعة الإيطالية', icon: 'armchair', colorKey: 'red' },
            { id: 'greenhouse', name: 'الجرين هاوس', icon: 'flower-2', colorKey: 'green' },
            { id: 'bar', name: 'البار', icon: 'glass-water', colorKey: 'purple' },
            { id: 'pool', name: 'حمام السباحة', icon: 'waves', colorKey: 'cyan' },
        ];
        // ─── لون مخصص للقاعة (من البالتة): بنولّد كلاسات CSS ديناميكية للون المختار ───
        const _hallCustomCssDone = new Set();
        function normHex(v) {
            const x = String(v || '').trim().toLowerCase();
            return /^#[0-9a-f]{6}$/.test(x) ? x : '';
        }
        function _mixHex(hex, target, t) { // t: نسبة الخلط مع اللون الهدف (0..255 للقناة)
            const n = parseInt(hex.slice(1), 16);
            const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
            return ch.map(c => Math.round(c * (1 - t) + target * t));
        }
        function ensureCustomHallCss(hex) {
            const id = hex.slice(1);
            if (_hallCustomCssDone.has(id)) return;
            _hallCustomCssDone.add(id);
            let st = document.getElementById('hallCustomCss');
            if (!st) { st = document.createElement('style'); st.id = 'hallCustomCss'; document.head.appendChild(st); }
            const [r, g, b] = _mixHex(hex, 0, 0);
            const dk = _mixHex(hex, 0, 0.42);      // نص داكن على خلفية فاتحة (الوضع العادي)
            const lt = _mixHex(hex, 255, 0.35);    // نص فاتح (الوضع الداكن)
            st.appendChild(document.createTextNode(
                `.hcx-${id}{background-color:rgba(${r},${g},${b},.13);color:rgb(${dk.join(',')});}` +
                `.hcxb-${id}{border-color:${hex} !important;}` +
                `html.dark .hcx-${id}{background-color:rgba(${r},${g},${b},.20);color:rgb(${lt.join(',')});}`
            ));
        }
        function normalizeHall(h) {
            const key = (h && HALL_COLOR_PRESETS[h.colorKey]) ? h.colorKey : 'blue';
            const p = HALL_COLOR_PRESETS[key];
            const cc = normHex(h && h.customColor);
            if (cc) {
                ensureCustomHallCss(cc);
                return { id: String(h.id), name: String(h.name || ''), icon: h.icon || 'building-2', colorKey: key,
                         customColor: cc, color: 'hcx-' + cc.slice(1), border: 'hcxb-' + cc.slice(1), dot: cc };
            }
            return { id: String(h.id), name: String(h.name || ''), icon: h.icon || 'building-2', colorKey: key,
                     color: p.color, border: p.border, dot: p.dot };
        }
        // مصفوفة واحدة تُعدَّل في مكانها حتى تبقى كل المراجع الحالية صالحة
        const HALLS = DEFAULT_HALLS.map(normalizeHall);
        function applyHalls(list) { HALLS.length = 0; list.filter(h => h && h.id).map(normalizeHall).forEach(h => HALLS.push(h)); }
        // ─── فوتوسيشن: مش قاعة حقيقية — مش بتظهر في قوائم القاعات ولا إحصائيات الداشبورد ───
        // بتتعامل كحجز عادي (مزامنة/إشعارات/أرشيف) بقاعة افتراضية ثابتة، وبتسمح بأكتر من حجز في نفس اليوم
        const PHOTO_HALL_ID = 'photoshoot';
        const PHOTO_HALL = normalizeHall({ id: PHOTO_HALL_ID, name: 'فوتوسيشن', icon: 'camera', colorKey: 'pink' });
        function findHall(id) { return HALLS.find(h => h.id === id) || (id === PHOTO_HALL_ID ? PHOTO_HALL : undefined); }
        // الاسم اللي يظهر في الكاليندر: الفوتوسيشن بدون اسم العميل (الاسم بيظهر في تفاصيل الحجز فقط)
        function calLabel(b) {
            if (b && b.eventType === 'photoshoot') return (b.photoshoot && b.photoshoot.sub === 'prep') ? 'غرفة تجهيز' : 'فوتوسيشن';
            return b ? b.companyName : '';
        }
        // تصغير خط الاسم تلقائياً في شرائط الكاليندر لو الاسم أطول من الشريط (بدل القص بنقط ...)
        // لو الاسم لسه أطول من الحد الأدنى للخط، بيتقص بنقط زي الأول.
        function fitBookingTagNames() {
            const MIN_PX = 8.5;
            const spans = Array.from(document.querySelectorAll('.booking-tag > span'));
            if (!spans.length) return;
            spans.forEach(sp => { sp.style.fontSize = ''; });
            const m = spans.map(sp => ({
                sp: sp,
                sw: sp.scrollWidth,
                cw: sp.clientWidth,
                base: parseFloat(getComputedStyle(sp).fontSize) || 12
            }));
            m.forEach(x => {
                if (x.cw > 0 && x.sw > x.cw + 1) {
                    const px = Math.max(MIN_PX, Math.min(x.base, x.base * (x.cw / x.sw) - 0.3));
                    if (px < x.base) x.sp.style.fontSize = px.toFixed(1) + 'px';
                }
            });
        }
        (function initBookingTagFit() {
            let raf = 0;
            const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fitBookingTagNames); };
            const start = () => {
                // بنراقب إضافة/تغيير العناصر فقط (مش الـ style) عشان ما يحصلش loop
                new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
                window.addEventListener('resize', schedule);
                if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
                schedule();
            };
            if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
        })();
        function evEmoji(b) { return b && b.eventType === 'wedding' ? '💍 ' : (b && b.eventType === 'photoshoot' ? '📷 ' : ''); }
        function hallDotColor(id) { const h = findHall(id); return h ? h.dot : '#94a3b8'; }

        let state = {
            currentUserEmail: localStorage.getItem('hotel_app_email') || '',
            isLoggedIn: !!localStorage.getItem('hotel_app_email'),
            users: [],   // دليل المستخدمين (بريد + تاريخ فقط، بدون كلمات سر) — يُحمَّل للأدمن فقط عند فتح شاشة المستخدمين
            view: 'dashboard',
            activeTab: 'calendar',
            selectedHall: null,
            bookings: JSON.parse(localStorage.getItem('hotel_bookings_local')) || [],
            activityLogs: JSON.parse(localStorage.getItem('hotel_logs_local')) || [],
            pendingDeletions: JSON.parse(localStorage.getItem('hotel_deleted_ids')) || [],
            notifications: JSON.parse(localStorage.getItem('hotel_notifications')) || [], 
            weddingSettings: JSON.parse(localStorage.getItem('hotel_wedding_settings')) || {
                packages: DEFAULT_WEDDING_PACKAGES.map(p => ({ ...p })),
                extras:   DEFAULT_WEDDING_EXTRAS.map(e => ({ ...e }))
            },
            currentMonth: new Date().getMonth(),
            currentYear: new Date().getFullYear(),
            selectedDay: new Date().toISOString().split('T')[0], // اليوم المحدد (عرض الموبايل)
            calView: (function () { try { return localStorage.getItem('resta_cal_view') === 'week' ? 'week' : 'month'; } catch (e) { return 'month'; } })(), // عرض الموبايل: 'month' | 'week'
            weekStart: null, // أول يوم (سبت) في الأسبوع المعروض YYYY-MM-DD
            freeHallId: null, // موبايل: قاعة مختارة لتمييز أيامها الفاضية (عرض فقط — لا يُحفظ)
            editingBookingId: null,
            confirmingTempId: null, // حجز مؤقت بيتأكد حاليًا عن طريق فورم الحجز (بيتجاهل نفسه في فحص التعارض)
            isSyncing: false,
            // --- Race condition fix ---
            // يُزاد بمقدار 1 في كل عملية حذف/تعديل قبل أي fetch
            // الـ syncToCloud يتحقق منه بعد الـ fetch: لو تغيّر = فيه عملية أحدث → يتوقف
            _opsVersion: 0,
            // طابور: لو جاء طلب مزامنة وفيه واحدة جارية، ننتظر ثم نُعيد
            _syncPending: false
        };

        // --- Core Functions ---
        window.onload = () => {
            init();
            hideRestaSplashScreen();
            // تم استبدال الفحص الدوري (setInterval كل SYNC_INTERVAL) بالاشتراك اللحظي
            // على meta/updatedAt — يتم تفعيله داخل init() / performLogin() عبر setupRealtimeSync()
            document.addEventListener('click', function(e) {
                const moreContainer = document.getElementById('moreMenuContainer');
                const moreDd = document.getElementById('moreMenuDropdown');
                if (moreDd && moreContainer && !moreContainer.contains(e.target)) {
                    moreDd.classList.add('hidden');
                }
                const gamesContainer = document.getElementById('gamesDropdownContainer');
                const gamesDd = document.getElementById('gamesDropdown');
                if (gamesDd && gamesContainer && !gamesContainer.contains(e.target)) {
                    gamesDd.classList.add('hidden');
                }
                // Close any open attachment dropdowns when clicking outside
                // both the dropdown itself (now living under <body>) and its
                // trigger button.
                document.querySelectorAll('.attachment-dropdown:not(.hidden)').forEach(dd => {
                    const btn = dd._ownerBtn;
                    if (!dd.contains(e.target) && !(btn && btn.contains(e.target))) {
                        dd.classList.add('hidden');
                    }
                });
            });

            // تمرير تلقائي للصفحة لأعلى/لأسفل أثناء سحب حجز (يفيد خصوصاً على الموبايل
            // حيث لا يظهر التقويم كاملاً على الشاشة أثناء السحب)
            document.addEventListener('dragover', handleGlobalDragAutoScroll);
            document.addEventListener('touchmove', handleGlobalTouchAutoScroll, { passive: true });
            document.addEventListener('dragend', stopDragAutoScroll);
            document.addEventListener('drop', stopDragAutoScroll);
        };

        // إخفاء شاشة الترحيب بعد جاهزية التطبيق مع ضمان ظهورها لفترة كافية لرؤية الحركة
        function hideRestaSplashScreen() {
            const MIN_SPLASH_MS = 900;
            const splashStart = window.__restaSplashStart || Date.now();
            const elapsed = Date.now() - splashStart;
            const remaining = Math.max(0, MIN_SPLASH_MS - elapsed);
            setTimeout(() => {
                const splash = document.getElementById('restaSplashScreen');
                if (splash) {
                    splash.classList.add('splash-hide');
                    setTimeout(() => splash.remove(), 800);
                }
            }, remaining);
        }

        function init() {
            if(typeof lucide!=="undefined") refreshIcons();
            updateLoginScreenBiometricButton();
            
            // تنظيف أي بيانات مستخدمين قديمة (فيها كلمات سر) كانت محفوظة على هذا الجهاز
            ['hotel_users_db', 'hotel_deleted_users', 'hotel_dirty_users', 'hotel_users_cleanup_v1']
                .forEach(k => localStorage.removeItem(k));

            // Migrate legacy bookings: assign groupId from id prefix if missing
            let migrated = false;
            state.bookings.forEach(b => {
                if (!b.groupId) {
                    b.groupId = b.id.toString().split('_d')[0];
                    migrated = true;
                }
            });
            if (migrated) localStorage.setItem('hotel_bookings_local', JSON.stringify(state.bookings));

            // الجلسة الحقيقية مصدرها Firebase Auth، مش localStorage: ننتظر استرجاع الجلسة المحفوظة
            // ونتأكد إنها مطابقة للمستخدم المخزّن قبل فتح التطبيق.
            authReadyPromise.then(reconcileSession);
        }

        // مطابقة حالة الواجهة مع جلسة Firebase Auth الفعلية
        function reconcileSession(u) {
            const localEmail = state.currentUserEmail;
            const uEmail = u && u.email ? u.email.toLowerCase() : '';

            if (!state.isLoggedIn) return;

            const valid = u && (localEmail === GUEST_EMAIL ? u.isAnonymous : (!u.isAnonymous && uEmail === localEmail));
            if (!valid) {
                // الجلسة انتهت أو لا تطابق المستخدم المخزّن → نرجّع شاشة تسجيل الدخول
                state.currentUserEmail = '';
                state.isLoggedIn = false;
                localStorage.removeItem('hotel_app_email');
                hideBiometricLockScreen();
                document.getElementById('app').style.display = 'none';
                document.getElementById('loginModal').style.display = 'flex';
                updateLoginScreenBiometricButton();
                return;
            }
            // جلسة زائر مستعادة بدون اسم محفوظ → نرجّعه لشاشة الدخول ليكتب اسمه (الزائر لازم يكون له اسم)
            if (localEmail === GUEST_EMAIL && !getGuestName()) {
                state.currentUserEmail = '';
                state.isLoggedIn = false;
                localStorage.removeItem('hotel_app_email');
                hideBiometricLockScreen();
                document.getElementById('app').style.display = 'none';
                document.getElementById('loginModal').style.display = 'flex';
                updateLoginScreenBiometricButton();
                return;
            }
            attemptAutoUnlock();
        }

        // ─── إعدادات باقات الأفراح والخطوبة (مشتركة بين جميع المستخدمين) ───
        function teardownWeddingSettingsListener() {
            try { db.ref('weddingSettings').off('value'); } catch (e) {}
        }
        // القراءة تحتاج جلسة Firebase صالحة (زائر أو موظف)، فنشغّل/نوقف الاشتراك مع حالة الدخول
        auth.onAuthStateChanged((u) => {
            if (u) { setupWeddingSettingsListener(); setupHallsListener(); setupDayNotesListener(); setupTempBookingsListener(); } else { teardownWeddingSettingsListener(); teardownHallsListener(); teardownDayNotesListener(); teardownTempBookingsListener(); }
            // ملاحظات الحجوزات الخاصة: بتتحمّل للأدمن بس (بالإيميل وكلمة المرور، مش الزائر)
            if (u && !u.isAnonymous && u.email === ADMIN_EMAIL) { setupAdminNotesListener(); } else { teardownAdminNotesListener(); }
        });
        function setupHallsListener() {
            if (!CLOUD_ENABLED) return;
            teardownHallsListener();
            db.ref('hallsSettings').on('value', (snap) => {
                try {
                    const list = fbValToArray(snap.val());
                    const before = JSON.stringify(HALLS.map(h => [h.id, h.name, h.colorKey, h.customColor || '']));
                    applyHalls(list.length ? list : DEFAULT_HALLS);
                    const changed = before !== JSON.stringify(HALLS.map(h => [h.id, h.name, h.colorKey, h.customColor || '']));
                    // نعيد الرسم فقط لو القاعات اتغيرت فعلاً (عشان ما نلمسش أي حاجة تانية في التطبيق)
                    if (changed && state.isLoggedIn && document.getElementById('app').style.display !== 'none') render();
                    const m = document.getElementById('hallsManageModal');
                    if (changed && m && !m.classList.contains('hidden') && !_hallsDirty) { _hallsDraft = HALLS.map(h => ({ id: h.id, name: h.name, icon: h.icon, colorKey: h.colorKey, customColor: h.customColor || '' })); renderHallsManageBody(); }
                } catch (e) { console.warn('halls update failed:', e); }
            }, (err) => { console.warn('hallsSettings listener cancelled:', err && err.code); });
        }
        function teardownHallsListener() {
            try { db.ref('hallsSettings').off('value'); } catch (e) {}
        }

        // ─── ملاحظات الأيام (أعياد / عطلات رسمية / تذكير) ───────────────────────
        // مستقلة تمامًا عن الحجوزات: عقدة dayNotes/<YYYY-MM-DD> في Firebase.
        // الكل يقرأ، والأدمن بس اللي يكتب/يعدّل/يحذف (القواعد بتمنع غيره من جهة السيرفر).
        let DAY_NOTES = {};
        function getDayNote(dateStr) {
            const n = DAY_NOTES && DAY_NOTES[dateStr];
            return (n && typeof n.text === 'string' && n.text.trim()) ? n : null;
        }
        function setupDayNotesListener() {
            if (!CLOUD_ENABLED) return;
            teardownDayNotesListener();
            db.ref('dayNotes').on('value', (snap) => {
                try {
                    const v = snap.val() || {};
                    const changed = JSON.stringify(v) !== JSON.stringify(DAY_NOTES);
                    DAY_NOTES = v;
                    if (!changed) return;
                    if (state.isLoggedIn && document.getElementById('app').style.display !== 'none'
                        && !(state.view === 'hall_detail' && state.activeTab === 'form')) render();
                    const dm = document.getElementById('detailsModal');
                    if (dm && !dm.classList.contains('hidden')) {
                        const d = document.getElementById('modalDateTitle').dataset.date;
                        if (d) refreshDayDetails(d);
                    }
                } catch (e) { console.warn('dayNotes update failed:', e); }
            }, (err) => { console.warn('dayNotes listener cancelled:', err && err.code); });
        }
        function teardownDayNotesListener() {
            try { db.ref('dayNotes').off('value'); } catch (e) {}
        }

        // ─── الحجز المؤقت (Temp Hold) ────────────────────────────────────────────
        // مخزّن في عقدة مستقلة tempBookings/<id> في Firebase — مش جوه bookings ولا logs ولا meta/updatedAt.
        // يعني: مفيش أي إشعار أندرويد بيتولّد منه، ومش داخل في الإحصائيات ولا التصدير ولا الطباعة.
        // لما الحجز يتأكد بيتحوّل لحجز فعلي بالطريقة العادية (فورم الحجز) → وساعتها بس بيتبعت إشعار الأندرويد.
        // الحجز المؤقت: طول اليوم، مفتوح المدة لحد التأكيد أو الإلغاء، وبيقفل القاعة قدام أي حجز تاني.
        // الإشعارات الداخلية (جرس + رسالة) بتظهر لكل المستخدمين والزوار أول ما يفتحوا التطبيق.
        let TEMP_BOOKINGS = {};
        const TEMP_KNOWN_KEY = 'resta_temp_known_v1';
        const TEMP_TOMBSTONE_MS = 3 * 24 * 3600 * 1000; // الحجز المؤقت المنتهي (متأكد/ملغي) بيتشال بعد 3 أيام
        const TEMP_MAX_DAYS = 120;

        function tempDatesOf(t) {
            if (!t) return [];
            let d = t.dates;
            if (d && !Array.isArray(d) && typeof d === 'object') d = Object.keys(d).map(k => d[k]);
            return (Array.isArray(d) ? d : []).filter(x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x)).sort();
        }
        function tempIsHeld(t) { return !!t && (t.status || 'held') === 'held' && tempDatesOf(t).length > 0; }
        function activeTempHolds() { return Object.keys(TEMP_BOOKINGS).map(k => TEMP_BOOKINGS[k]).filter(tempIsHeld); }
        function tempHoldsOn(dateStr, hallId) {
            return activeTempHolds()
                .filter(t => (!hallId || t.hallId === hallId) && tempDatesOf(t).indexOf(dateStr) !== -1)
                .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
        }
        // أول حجز مؤقت بيقفل القاعة في اليوم ده (ignoreId = حجز مؤقت نتجاهله، مثلًا اللي بيتأكد أو بيتعدّل)
        function tempHoldBlocks(hallId, dateStr, ignoreId) {
            if (!hallId || hallId === PHOTO_HALL_ID) return null;
            return tempHoldsOn(dateStr, hallId).filter(t => !ignoreId || t.id !== ignoreId)[0] || null;
        }
        // الأيام اللي اتشالت من وسط نطاق الحجز المؤقت (أيام منفصلة)
        function tempExcludedDays(id) {
            const out = new Set();
            const ds = tempDatesOf(TEMP_BOOKINGS[id]);
            if (!ds.length) return out;
            let cur = ds[0], guard = 0;
            while (cur <= ds[ds.length - 1] && guard++ < 400) {
                if (ds.indexOf(cur) === -1) out.add(cur);
                cur = addDaysStr(cur, 1);
            }
            return out;
        }
        function tempDatesLabel(dates) {
            const f = d => d.split('-').reverse().join('/');
            const runs = [];
            let s = null, p = null;
            dates.forEach(d => {
                if (s === null) { s = p = d; }
                else if (addDaysStr(p, 1) === d) { p = d; }
                else { runs.push([s, p]); s = p = d; }
            });
            if (s !== null) runs.push([s, p]);
            return runs.map(r => r[0] === r[1] ? f(r[0]) : f(r[0]) + ' إلى ' + f(r[1])).join(' ، ');
        }
        function tempHallName(t) { const h = findHall(t && t.hallId); return (h && h.name) || (t && t.hallName) || ''; }
        function tempCountLabel(nBookings, nHolds) {
            const parts = [];
            if (nBookings) parts.push(nBookings + ' حجز');
            if (nHolds) parts.push(nHolds + ' مؤقت');
            return parts.length ? parts.join(' + ') : 'لا توجد حجوزات';
        }
        // الأدمن + صاحب الحجز المؤقت يقدروا يعدّلوا/يأكدوا/يلغوا (نفس منطق صلاحيات الحجوزات العادية)
        function canManageTemp(t) {
            return !!t && state.isLoggedIn && !isGuest() && (state.currentUserEmail === ADMIN_EMAIL || t.createdBy === state.currentUserEmail);
        }
        // سحب وإفلات الحجز المؤقت: بنعيد استخدام نفس معالجات سحب الحجوزات، والمعرّف بيبدأ بـ temp: ومعاه اليوم المسحوب
        function tempDragAttrs(t, dateStr) {
            if (!canManageTemp(t)) return '';
            const tok = escapeHtml('temp:' + t.id + '@' + dateStr);
            return `draggable="true" ondragstart="handleBookingDragStart(event, '${tok}')" ondragend="handleBookingDragEnd(event)" ontouchstart="handleBookingTouchStart(event, '${tok}')" ontouchmove="handleBookingTouchMove(event)" ontouchend="handleBookingTouchEnd(event)" ontouchcancel="handleBookingTouchCancel(event)"`;
        }
        // يوم فيه حجوزات مؤقتة بس (من غير حجوزات فعلية في نفس العرض)
        function _tempOnlyDay(dateStr) {
            const hallId = (state.view !== 'dashboard' && state.selectedHall) ? state.selectedHall.id : null;
            const real = state.bookings.some(b => b.startDate === dateStr && (!hallId || b.hallId === hallId));
            return !real && tempHoldsOn(dateStr, hallId).length > 0;
        }

        // ── عناصر العرض في التقويم ──
        function tempTagHtml(t, dateStr) {
            const name = escapeHtml(t.company || '');
            return `<div class="booking-tag temp-hold-tag" style="--hc:${hallDotColor(t.hallId)};"
                         title="${escapeHtml(tempHallName(t))}: ${name} — حجز مؤقت${canManageTemp(t) ? ' (اسحب لنقله ليوم آخر)' : ''}"
                         ${tempDragAttrs(t, dateStr)}
                         onclick="if(!isMobileCalendar()){event.stopPropagation(); openTempModal({date:'${dateStr}', focus:'${escapeHtml(t.id)}'})}">
                        <span>⏳ ${name}</span>
                    </div>`;
        }
        function tempAgendaItemHtml(t, dateStr) {
            return `<div onclick="openTempModal({date:'${dateStr}', focus:'${escapeHtml(t.id)}'})"
                         style="border-right:4px solid ${hallDotColor(t.hallId)};"
                         ${tempDragAttrs(t, dateStr)}
                         class="agenda-item temp-hold-item flex items-center gap-2 rounded-xl px-3 py-2 shadow-sm active:opacity-80">
                        <div class="min-w-0 flex-1">
                            <div class="text-sm font-black truncate">⏳ ${escapeHtml(t.company || '')}</div>
                            <div class="text-[11px] font-bold opacity-70 truncate">${escapeHtml(tempHallName(t))} · حجز مؤقت</div>
                        </div>
                        <div class="text-[11px] font-black shrink-0">طوال اليوم</div>
                    </div>`;
        }
        function tempAddBtnHtml(dateStr, iconOnly) {
            return `<button onclick="openTempHoldEditor({date:'${dateStr}'})" title="حجز مؤقت" class="shrink-0 flex items-center gap-1 bg-amber-50 text-amber-800 border border-amber-200 text-xs font-black rounded-lg px-2 py-1.5 active:scale-95 transition-transform temp-add-btn">${iconOnly ? '<span>مؤقت</span>' : '<span>⏳</span><span>مؤقت</span>'}</button>`;
        }
        // شريط الحجوزات المؤقتة داخل نافذة تفاصيل اليوم
        function tempDayStripHtml(dateStr) {
            const hallId = (state.view !== 'dashboard' && state.selectedHall) ? state.selectedHall.id : null;
            const list = tempHoldsOn(dateStr, hallId);
            if (!list.length) return '';
            return `<div class="temp-strip">
                        <div class="temp-strip-title">⏳ حجوزات مؤقتة في هذا اليوم</div>
                        ${list.map(t => `<button type="button" class="temp-strip-item" onclick="openTempModal({date:'${dateStr}', focus:'${escapeHtml(t.id)}'})"><span class="truncate">${escapeHtml(t.company || '')}</span><small>${escapeHtml(tempHallName(t))}</small></button>`).join('')}
                    </div>`;
        }

        // ── الاشتراك اللحظي ──
        function setupTempBookingsListener() {
            if (!CLOUD_ENABLED) return;
            teardownTempBookingsListener();
            db.ref('tempBookings').on('value', (snap) => {
                try {
                    const raw = snap.val() || {};
                    const next = {};
                    Object.keys(raw).forEach(k => {
                        const t = raw[k];
                        if (t && typeof t === 'object') next[k] = Object.assign({}, t, { id: k });
                    });
                    const changed = JSON.stringify(next) !== JSON.stringify(TEMP_BOOKINGS);
                    TEMP_BOOKINGS = next;
                    _tempScheduleDiff();
                    _tempPruneOld();
                    if (!changed) return;
                    if (state.isLoggedIn && document.getElementById('app').style.display !== 'none'
                        && !(state.view === 'hall_detail' && state.activeTab === 'form')) render();
                    const dm = document.getElementById('detailsModal');
                    if (dm && !dm.classList.contains('hidden')) {
                        const d = document.getElementById('modalDateTitle').dataset.date;
                        if (d) refreshDayDetails(d);
                    }
                    _tempRenderModal();
                } catch (e) { console.warn('tempBookings update failed:', e); }
            }, (err) => { console.warn('tempBookings listener cancelled:', err && err.code); });
        }
        function teardownTempBookingsListener() {
            try { db.ref('tempBookings').off('value'); } catch (e) {}
            TEMP_BOOKINGS = {};
        }

        // ── الإشعارات الداخلية (من غير أندرويد) ──
        // بنقارن آخر حالة شافها الجهاز ده (محفوظة محليًا) بالحالة الحالية، فالمستخدم/الزائر اللي يفتح التطبيق
        // بعد غياب يلاقي إشعارات بكل حجز مؤقت اتضاف/اتعدّل/اتلغى وهو مش موجود.
        function _tempSig(t) {
            return [t.status || 'held', t.hallId || '', t.company || '', t.phone || '', t.notes || '', tempDatesOf(t).join(',')].join('|');
        }
        let _tempDiffTimer = null;
        function _tempScheduleDiff() {
            if (_tempDiffTimer) return;
            let tries = 0;
            const tick = () => {
                _tempDiffTimer = null;
                const appEl = document.getElementById('app');
                const ready = state.isLoggedIn && appEl && appEl.style.display !== 'none';
                if (!ready) { if (++tries < 180) _tempDiffTimer = setTimeout(tick, 1000); return; }
                try { _tempRunDiff(); } catch (e) { console.warn('temp diff failed', e); }
            };
            _tempDiffTimer = setTimeout(tick, 300);
        }
        function _tempRunDiff() {
            let known = null;
            try { known = JSON.parse(localStorage.getItem(TEMP_KNOWN_KEY) || 'null'); } catch (e) { known = null; }
            const cur = {};
            Object.keys(TEMP_BOOKINGS).forEach(id => { cur[id] = _tempSig(TEMP_BOOKINGS[id]); });
            if (known && typeof known === 'object') {
                const me = state.currentUserEmail;
                const msgs = [];
                Object.keys(TEMP_BOOKINGS).forEach(id => {
                    const t = TEMP_BOOKINGS[id];
                    const held = tempIsHeld(t);
                    const prev = known[id];
                    const lastBy = t.updatedBy || t.createdBy || '';
                    if (lastBy === me) return; // عمليتي أنا — مفيش داعي أنبّه نفسي
                    const who = _nameFromEmail(lastBy) || 'مستخدم آخر';
                    const hall = tempHallName(t);
                    const first = tempDatesOf(t)[0] || undefined;
                    if (prev === undefined) {
                        if (held) msgs.push({ type: 'add', date: first, text: `حجز مؤقت جديد من ${who}: ${t.company || ''} - ${hall} - ${tempDatesLabel(tempDatesOf(t))}` });
                    } else if (prev !== cur[id]) {
                        const prevHeld = String(prev).indexOf('held|') === 0;
                        if (prevHeld && held) msgs.push({ type: 'add', date: first, text: `تم تعديل حجز مؤقت بواسطة ${who}: ${t.company || ''} - ${hall} - ${tempDatesLabel(tempDatesOf(t))}` });
                        else if (prevHeld && t.status === 'cancelled') msgs.push({ type: 'delete', date: undefined, text: `تم إلغاء حجز مؤقت بواسطة ${who}: ${t.company || ''} - ${hall} - ${tempDatesLabel(tempDatesOf(t))}` });
                        // status=confirmed: الحجز الفعلي بيوصل بإشعاره العادي (حجز جديد)، فمفيش إشعار تاني هنا
                    }
                });
                if (msgs.length > 3) {
                    addNotification(`تحديثات على ${msgs.length} حجوزات مؤقتة`, 'add');
                } else {
                    msgs.forEach(m => {
                        addNotification(m.text, m.type, m.date);
                        showToast(m.text, m.type === 'delete' ? 'error' : 'success', m.date);
                    });
                }
            }
            try { localStorage.setItem(TEMP_KNOWN_KEY, JSON.stringify(cur)); } catch (e) {}
        }
        // تنضيف الحجوزات المنتهية (متأكدة/ملغية) القديمة
        function _tempPruneOld() {
            if (!state.isLoggedIn || isGuest()) return;
            const now = Date.now();
            Object.keys(TEMP_BOOKINGS).forEach(id => {
                const t = TEMP_BOOKINGS[id];
                if ((t.status || 'held') === 'held') return;
                const at = Date.parse(t.resolvedAt || t.updatedAt || '');
                if (isFinite(at) && now - at > TEMP_TOMBSTONE_MS) db.ref('tempBookings/' + id).remove().catch(() => {});
            });
        }

        // ── الكتابة ──
        function _tempResolve(id, status) {
            const now = new Date().toISOString();
            return db.ref('tempBookings/' + id).update({
                status: status, resolvedAt: now, resolvedBy: state.currentUserEmail,
                updatedBy: state.currentUserEmail, updatedAt: now
            });
        }
        async function cancelTempHold(id) {
            const t = TEMP_BOOKINGS[id];
            if (!t || !tempIsHeld(t) || !canManageTemp(t)) return;
            if (!confirm('إلغاء الحجز المؤقت لـ "' + (t.company || '') + '"؟ القاعة هتتفتح للحجز تاني.')) return;
            try {
                await _tempResolve(id, 'cancelled');
                showToast('تم إلغاء الحجز المؤقت', 'success');
            } catch (err) {
                showToast('تعذر إلغاء الحجز المؤقت: ' + (err && err.message || ''), 'error');
            }
        }
        // تأكيد: بنفتح فورم الحجز العادي مليان ببيانات الحجز المؤقت، وبمجرد الحفظ الحجز المؤقت بيتقفل والحجز الفعلي بيتكتب (ومعاه إشعار الأندرويد)
        function confirmTempHold(id) {
            const t = TEMP_BOOKINGS[id];
            if (!t || !tempIsHeld(t) || !canManageTemp(t)) return;
            const dates = tempDatesOf(t);
            let from = dates[0];
            if (state.currentUserEmail !== ADMIN_EMAIL) { const fut = dates.find(d => !isPastDateStr(d)); if (fut) from = fut; }
            closeTempModal();
            openNewBookingForDate(from, t.hallId, id);
            const modal = document.getElementById('globalBookingModal');
            if (!modal || modal.classList.contains('hidden') || state.confirmingTempId !== id) return;
            const form = document.getElementById('globalBookingForm');
            form.hallId.value = t.hallId;
            form.company.value = t.company || '';
            form.phone.value = t.phone || '';
            form.notes.value = t.notes || '';
            form.dateFrom.value = from;
            form.dateTo.value = dates[dates.length - 1];
            const titleEl = document.getElementById('globalModalTitle');
            if (titleEl) titleEl.textContent = 'تأكيد حجز مؤقت';
        }

        // ── نافذة القائمة / التفاصيل ──
        function closeTempEditor() { const w = document.getElementById('tempEditorOverlay'); if (w) w.remove(); }
        function closeTempModal() { const w = document.getElementById('tempHoldOverlay'); if (w) w.remove(); }
        function openTempModal(opts) {
            let wrap = document.getElementById('tempHoldOverlay');
            if (!wrap) {
                wrap = document.createElement('div');
                wrap.id = 'tempHoldOverlay';
                wrap.className = 'fixed inset-0'; // عشان زر الرجوع في الموبايل يلقط الشاشة ويقفلها
                wrap.setAttribute('style', 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:12px;background:rgba(15,23,42,.6)');
                wrap.addEventListener('click', (e) => { if (e.target === wrap) closeTempModal(); });
                document.body.appendChild(wrap);
            }
            wrap._opts = opts || {};
            _tempRenderModal();
        }
        function _tempCardHtml(t) {
            const dates = tempDatesOf(t);
            const manage = canManageTemp(t);
            const id = escapeHtml(t.id);
            const phone = t.phone
                ? `<a href="tel:${escapeHtml(t.phone)}" class="font-mono font-bold hover:underline" dir="ltr">${escapeHtml(t.phone)}</a>
                   <a href="${getWhatsAppLink(t.phone)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" class="th-wa">واتساب</a>`
                : '<span class="text-slate-400">لا يوجد رقم</span>';
            const created = t.createdAt && isFinite(Date.parse(t.createdAt))
                ? new Date(t.createdAt).toLocaleDateString('ar-EG') + ' ' + new Date(t.createdAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }) : '';
            return `<div class="th-card" data-tid="${id}" style="border-right:5px solid ${hallDotColor(t.hallId)};">
                <div class="flex items-center gap-2 flex-wrap mb-1">
                    <span class="th-badge">⏳ حجز مؤقت — طوال اليوم</span>
                    <span class="text-xs font-black px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-700">${escapeHtml(tempHallName(t))}</span>
                </div>
                <h4 class="font-black text-lg text-[#6E1418] mb-2">${escapeHtml(t.company || '')}</h4>
                <div class="th-rows text-sm text-slate-600">
                    <div class="th-row"><span class="th-k">📅 التواريخ</span><span class="font-bold">${escapeHtml(tempDatesLabel(dates))} <small class="text-slate-400">(${dates.length} يوم)</small></span></div>
                    <div class="th-row"><span class="th-k">📞 التليفون</span><span>${phone}</span></div>
                    ${t.notes ? `<div class="th-row"><span class="th-k">📝 ملاحظات</span><span class="whitespace-pre-wrap break-words font-medium">${escapeHtml(t.notes)}</span></div>` : ''}
                    <div class="th-row"><span class="th-k">👤 بواسطة</span><span class="font-medium">${escapeHtml(_nameFromEmail(t.createdBy) || '-')}${created ? ' <small class="text-slate-400">· ' + created + '</small>' : ''}</span></div>
                </div>
                ${manage ? `<div class="flex gap-2 mt-3 flex-wrap">
                    <button type="button" onclick="confirmTempHold('${id}')" class="th-btn th-btn-ok">✓ تأكيد الحجز</button>
                    <button type="button" onclick="openTempHoldEditor({id:'${id}'})" class="th-btn th-btn-edit">تعديل</button>
                    <button type="button" onclick="cancelTempHold('${id}')" class="th-btn th-btn-del">إلغاء الحجز</button>
                </div>` : ''}
            </div>`;
        }
        function _tempRenderModal() {
            const wrap = document.getElementById('tempHoldOverlay');
            if (!wrap) return;
            const opts = wrap._opts || {};
            let list = activeTempHolds();
            let title = '⏳ الحجوزات المؤقتة', sub = '';
            if (opts.date) {
                list = list.filter(t => tempDatesOf(t).indexOf(opts.date) !== -1);
                sub = new Date(opts.date + 'T00:00:00').toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
                if (!list.length) { closeTempModal(); return; }
            } else {
                sub = list.length ? list.length + ' حجز مؤقت مفتوح — القاعات مقفولة لحد التأكيد أو الإلغاء' : '';
            }
            list.sort((a, b) => (tempDatesOf(a)[0] || '').localeCompare(tempDatesOf(b)[0] || '') || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
            const canAdd = state.isLoggedIn && !isGuest();
            const addDate = opts.date ? `{date:'${opts.date}'}` : '';
            wrap.innerHTML = `
                <div class="bg-white w-full max-w-lg rounded-3xl shadow-2xl flex flex-col" style="direction:rtl;max-height:90vh;">
                    <div class="flex items-start justify-between gap-3 p-5 pb-3">
                        <div class="min-w-0">
                            <h3 class="text-lg font-black text-slate-800">${title}</h3>
                            ${sub ? `<p class="text-xs text-slate-500 font-bold mt-0.5">${escapeHtml(sub)}</p>` : ''}
                        </div>
                        <button type="button" onclick="closeTempModal()" class="shrink-0 w-9 h-9 rounded-full bg-slate-100 text-slate-500 font-black">✕</button>
                    </div>
                    ${canAdd ? `<div class="px-5 pb-2 flex flex-wrap items-center gap-1.5">
                        ${opts.date ? `<button type="button" onclick="closeTempModal(); openNewBookingForDate('${opts.date}')" class="flex items-center gap-1 bg-[#6E1418] text-white text-xs font-black rounded-lg px-2.5 py-1 hover:opacity-90 transition">حجز جديد</button>
                        <button type="button" onclick="closeTempModal(); openPhotoshootModal({date:'${opts.date}'})" class="flex items-center gap-1 bg-pink-50 text-pink-700 border border-pink-200 text-xs font-black rounded-lg px-2.5 py-1 hover:bg-pink-100 transition">📷 فوتوسيشن</button>` : ''}
                        <button type="button" onclick="openTempHoldEditor(${addDate})" class="flex items-center gap-1 bg-amber-50 text-amber-800 border border-amber-200 text-xs font-black rounded-lg px-2.5 py-1 hover:bg-amber-100 transition">⏳ حجز مؤقت</button>
                    </div>` : ''}
                    <div class="px-5 pb-2 overflow-y-auto flex-1" id="tempHoldBody">
                        ${list.length ? list.map(_tempCardHtml).join('') : '<div class="text-center text-sm font-bold text-slate-400 py-10">لا توجد حجوزات مؤقتة حاليًا</div>'}
                    </div>
                    <div class="pb-3"></div>
                </div>`;
            if (opts.focus && !wrap._focused) {
                wrap._focused = true;
                const el = wrap.querySelector('[data-tid="' + opts.focus + '"]');
                if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' });
            }
        }

        // ── فورم إنشاء/تعديل حجز مؤقت ──
        function _tempDayClash(hallId, dateStr, ignoreTempId) {
            const t = tempHoldBlocks(hallId, dateStr, ignoreTempId);
            if (t) return 'محجوزة مؤقتًا: ' + (t.company || '');
            if (checkConflict(hallId, dateStr, '', '', null, false, ignoreTempId || null)) return 'القاعة محجوزة';
            return null;
        }
        function openTempHoldEditor(opts) {
            opts = opts || {};
            if (!state.isLoggedIn || isGuest()) { showToast('الحجز المؤقت متاح للمستخدمين المسجلين فقط.', 'error'); return; }
            const editing = opts.id ? TEMP_BOOKINGS[opts.id] : null;
            if (opts.id && (!editing || !tempIsHeld(editing) || !canManageTemp(editing))) { showToast('الحجز المؤقت ده مش متاح للتعديل.', 'error'); return; }
            closeTempModal();
            const old = document.getElementById('tempEditorOverlay');
            if (old) old.remove();

            const isAdm = state.currentUserEmail === ADMIN_EMAIL;
            const today = new Date().toISOString().split('T')[0];
            const eDates = editing ? tempDatesOf(editing) : [];
            const startDate = editing ? eDates[0] : (opts.date || today);
            const endDate = editing ? eDates[eDates.length - 1] : startDate;
            const excluded = new Set(editing ? Array.from(tempExcludedDays(editing.id)) : []);
            const editId = editing ? editing.id : null;

            const wrap = document.createElement('div');
            wrap.id = 'tempEditorOverlay';
            wrap.className = 'fixed inset-0'; // عشان زر الرجوع في الموبايل يلقط الشاشة ويقفلها
            wrap.setAttribute('style', 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:100001;display:flex;align-items:center;justify-content:center;padding:12px;background:rgba(15,23,42,.6)');
            const inp = 'w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-800 font-bold outline-none focus:border-[#A88A45]';
            wrap.innerHTML = `
                <form class="bg-white w-full max-w-lg rounded-3xl p-5 shadow-2xl" style="direction:rtl;max-height:92vh;overflow-y:auto" autocomplete="off">
                    <div class="flex items-start justify-between gap-3 mb-1">
                        <h3 class="text-lg font-black text-slate-800">⏳ ${editing ? 'تعديل حجز مؤقت' : 'حجز مؤقت جديد'}</h3>
                        <button type="button" id="thX" aria-label="إغلاق" class="shrink-0 w-9 h-9 rounded-full bg-slate-100 text-slate-500 font-black">✕</button>
                    </div>
                    <p class="text-xs text-slate-500 font-bold mb-3 leading-relaxed">القاعة بتتقفل طوال اليوم لحد ما الحجز يتأكد أو يتلغي، والكل بيشوفه. ومش بيتحسب في الإحصائيات ومفيش إشعار أندرويد له.</p>
                    <label class="block text-xs font-black text-slate-500 mb-1">القاعة</label>
                    <select name="hall" class="${inp} mb-3">${HALLS.map(h => `<option value="${escapeHtml(h.id)}">${escapeHtml(h.name)}</option>`).join('')}</select>
                    <label class="block text-xs font-black text-slate-500 mb-1">اسم الجهة</label>
                    <input name="company" maxlength="120" class="${inp} mb-3" placeholder="اسم الجهة / العميل">
                    <label class="block text-xs font-black text-slate-500 mb-1">رقم التليفون</label>
                    <input name="phone" type="tel" maxlength="30" dir="ltr" class="${inp} mb-3" style="text-align:right" placeholder="01xxxxxxxxx">
                    <div class="grid grid-cols-2 gap-3 mb-2">
                        <div><label class="block text-xs font-black text-slate-500 mb-1">من تاريخ</label><input name="dateFrom" type="date" class="${inp}"></div>
                        <div><label class="block text-xs font-black text-slate-500 mb-1">إلى تاريخ</label><input name="dateTo" type="date" class="${inp}"></div>
                    </div>
                    <div class="flex items-center justify-between mb-1">
                        <span class="text-xs font-black text-slate-500">الأيام (اضغط على يوم لاستبعاده)</span>
                        <span id="thCount" class="text-xs font-black text-[#6E1418]"></span>
                    </div>
                    <div id="thDays" class="flex flex-wrap gap-1.5 mb-3"></div>
                    <label class="block text-xs font-black text-slate-500 mb-1">ملاحظات</label>
                    <textarea name="notes" rows="3" maxlength="500" class="${inp} mb-2" style="resize:none"></textarea>
                    <p id="thErr" class="hidden text-xs font-bold text-red-500 mb-2 leading-relaxed"></p>
                    <div class="flex gap-2 mt-3">
                        <button type="submit" id="thSave" class="flex-1 bg-[#6E1418] text-white font-black py-3 rounded-xl">${editing ? 'حفظ التعديل' : 'حفظ الحجز المؤقت'}</button>
                        <button type="button" id="thCancel" class="px-5 bg-slate-100 text-slate-600 font-bold py-3 rounded-xl">إلغاء</button>
                    </div>
                </form>`;
            document.body.appendChild(wrap);

            const f = wrap.querySelector('form');
            const daysBox = wrap.querySelector('#thDays');
            const errEl = wrap.querySelector('#thErr');
            const showErr = (m) => { errEl.textContent = m; errEl.classList.remove('hidden'); };
            const clearErr = () => errEl.classList.add('hidden');
            const close = () => wrap.remove();

            f.hall.value = editing ? editing.hallId : (opts.hallId && HALLS.some(h => h.id === opts.hallId) ? opts.hallId : (HALLS[0] ? HALLS[0].id : ''));
            f.company.value = editing ? (editing.company || '') : (opts.company || '');
            f.phone.value = editing ? (editing.phone || '') : (opts.phone || '');
            f.notes.value = editing ? (editing.notes || '') : (opts.notes || '');
            f.dateFrom.value = startDate;
            f.dateTo.value = (!editing && opts.dateTo && opts.dateTo >= startDate) ? opts.dateTo : endDate;

            const rangeDays = () => {
                const a = f.dateFrom.value, b = f.dateTo.value;
                if (!a || !b || b < a) return [];
                const out = [];
                let cur = a, guard = 0;
                while (cur <= b && guard++ <= TEMP_MAX_DAYS) { out.push(cur); cur = addDaysStr(cur, 1); }
                return out;
            };
            const drawDays = () => {
                const days = rangeDays();
                Array.from(excluded).forEach(d => { if (days.indexOf(d) === -1) excluded.delete(d); });
                const hallId = f.hall.value;
                let included = 0;
                daysBox.innerHTML = days.map(d => {
                    const off = excluded.has(d);
                    if (!off) included++;
                    const clash = (hallId && !off) ? _tempDayClash(hallId, d, editId) : null;
                    const lbl = parseDateStr(d).toLocaleDateString('ar-EG', { weekday: 'short', day: 'numeric', month: 'numeric' });
                    return `<button type="button" data-d="${d}" class="th-day ${off ? 'th-day-off' : ''} ${clash ? 'th-day-clash' : ''}" title="${clash ? escapeHtml(clash) : (off ? 'مستبعد — اضغط لإرجاعه' : 'اضغط لاستبعاد اليوم')}">${lbl}${clash ? ' ⛔' : ''}</button>`;
                }).join('');
                wrap.querySelector('#thCount').textContent = days.length ? included + ' يوم' : '';
            };
            daysBox.addEventListener('click', (e) => {
                const b = e.target.closest('button[data-d]');
                if (!b) return;
                const d = b.getAttribute('data-d');
                if (excluded.has(d)) excluded.delete(d); else excluded.add(d);
                clearErr(); drawDays();
            });
            ['dateFrom', 'dateTo', 'hall'].forEach(n => f[n].addEventListener('change', () => {
                if (n === 'dateFrom' && f.dateTo.value < f.dateFrom.value) f.dateTo.value = f.dateFrom.value;
                clearErr(); drawDays();
            }));
            drawDays();

            wrap.querySelector('#thCancel').addEventListener('click', close);
            wrap.querySelector('#thX').addEventListener('click', close);
            f.addEventListener('submit', async (e) => {
                e.preventDefault();
                clearErr();
                const hallId = f.hall.value;
                const hall = findHall(hallId);
                const company = f.company.value.trim();
                if (!hall) { showErr('اختر القاعة'); return; }
                if (!company) { showErr('اكتب اسم الجهة'); f.company.focus(); return; }
                if (!f.dateFrom.value || !f.dateTo.value || f.dateTo.value < f.dateFrom.value) { showErr('تاريخ النهاية لازم يكون بعد أو يساوي تاريخ البداية'); return; }
                if (diffDaysDateStr(f.dateFrom.value, f.dateTo.value) > TEMP_MAX_DAYS) { showErr('أقصى مدة للحجز المؤقت ' + TEMP_MAX_DAYS + ' يوم'); return; }
                const dates = rangeDays().filter(d => !excluded.has(d));
                if (!dates.length) { showErr('كل الأيام مستبعدة — اترك يوم واحد على الأقل'); return; }
                if (!isAdm) {
                    const bad = dates.filter(d => isPastDateStr(d) && !(editing && eDates.indexOf(d) !== -1));
                    if (bad.length) { showErr('لا يمكن الحجز في أيام منصرمة (' + bad.map(d => d.split('-').reverse().join('/')).join(' ، ') + '). هذه الصلاحية للأدمن فقط.'); return; }
                }
                const clashes = dates.map(d => ({ d: d, why: _tempDayClash(hallId, d, editId) })).filter(x => x.why);
                if (clashes.length) {
                    showErr('القاعة مش متاحة في: ' + clashes.map(x => x.d.split('-').reverse().join('/') + ' (' + x.why + ')').join(' ، ') + ' — استبعد الأيام دي أو غيّر القاعة.');
                    return;
                }
                if (editing && !tempIsHeld(TEMP_BOOKINGS[editing.id])) { showErr('الحجز المؤقت ده اتأكد أو اتلغى من مستخدم تاني.'); return; }
                const btn = wrap.querySelector('#thSave');
                btn.disabled = true; btn.textContent = 'جاري الحفظ...';
                const now = new Date().toISOString();
                const me = state.currentUserEmail;
                try {
                    const id = editing ? editing.id : db.ref('tempBookings').push().key;
                    const rec = {
                        hallId: hall.id, hallName: hall.name,
                        company: company, phone: f.phone.value.trim(), notes: f.notes.value.trim(),
                        dates: dates, status: 'held',
                        createdBy: editing ? (editing.createdBy || me) : me,
                        createdAt: editing ? (editing.createdAt || now) : now,
                        updatedBy: me, updatedAt: now
                    };
                    await db.ref('tempBookings/' + id).set(rec);
                    close();
                    showToast(editing ? 'تم تعديل الحجز المؤقت' : 'تم الحجز المؤقت — القاعة مقفولة لحد التأكيد أو الإلغاء', 'success');
                } catch (err) {
                    btn.disabled = false; btn.textContent = editing ? 'حفظ التعديل' : 'حفظ الحجز المؤقت';
                    showErr(err && err.code === 'PERMISSION_DENIED'
                        ? 'مفيش صلاحية للحفظ — لازم تضيف قواعد Firebase الخاصة بـ tempBookings.'
                        : 'تعذر الحفظ: ' + (err && err.message || ''));
                }
            });
            setTimeout(() => { try { f.company.focus(); } catch (e) {} }, 50);
        }


        // ─── ملاحظات الحجوزات الخاصة بالأدمن ──────────────────────────────────
        // مخزّنة في عقدة منفصلة adminNotes/<مفتاح الحجز> (مش جوه الحجز نفسه) عشان:
        //  1) القواعد تمنع أي حد غير الأدمن من قراءتها (قراءة bookings مفتوحة للموظفين والزوار).
        //  2) تغييرها مبيعدّلش عقدة bookings ولا meta/updatedAt، فمفيش أي إشعار بيتولّد.
        // المفتاح = groupId (أو id للحجوزات القديمة) → ملاحظة واحدة لكل حجز حتى لو متعدد الأيام.
        let ADMIN_NOTES = {};
        const ADMIN_NOTE_MAX = 5000;
        function isNotesAdmin() { return state.currentUserEmail === ADMIN_EMAIL; }
        function bookingNoteKey(b) {
            return b ? String(b.groupId || b.id || '').replace(/[.#$\[\]\/]/g, '_') : '';
        }
        function getAdminNoteByKey(key) {
            const n = key && ADMIN_NOTES && ADMIN_NOTES[key];
            return (n && typeof n.text === 'string') ? n.text : '';
        }
        function getAdminNote(b) { return getAdminNoteByKey(bookingNoteKey(b)); }
        function setupAdminNotesListener() {
            if (!CLOUD_ENABLED) return;
            teardownAdminNotesListener();
            db.ref('adminNotes').on('value', (snap) => {
                try {
                    const v = snap.val() || {};
                    const changed = JSON.stringify(v) !== JSON.stringify(ADMIN_NOTES);
                    ADMIN_NOTES = v;
                    if (!changed) return;
                    const dm = document.getElementById('detailsModal');
                    if (dm && !dm.classList.contains('hidden')) {
                        const d = document.getElementById('modalDateTitle').dataset.date;
                        if (d) refreshDayDetails(d);
                    }
                } catch (e) { console.warn('adminNotes update failed:', e); }
            }, (err) => { console.warn('adminNotes listener cancelled:', err && err.code); });
        }
        function teardownAdminNotesListener() {
            try { db.ref('adminNotes').off('value'); } catch (e) {}
            ADMIN_NOTES = {};
        }
        // حفظ/حذف ملاحظة حجز (أدمن بس). النص الفاضي = حذف الملاحظة.
        async function saveAdminNote(key, text) {
            if (!CLOUD_ENABLED || !isNotesAdmin() || !key) return false;
            const t = String(text || '').trim().slice(0, ADMIN_NOTE_MAX);
            try {
                if (!t) {
                    delete ADMIN_NOTES[key];
                    await db.ref('adminNotes/' + key).remove();
                } else {
                    const val = { text: t, updatedAt: new Date().toISOString() };
                    ADMIN_NOTES[key] = val;
                    await db.ref('adminNotes/' + key).set(val);
                }
                return true;
            } catch (err) {
                console.warn('saveAdminNote failed:', err);
                showToast(err && err.code === 'PERMISSION_DENIED'
                    ? 'تعذر حفظ الملاحظة الخاصة — تأكد من نشر قواعد Firebase الجديدة (adminNotes).'
                    : 'تعذر حفظ الملاحظة الخاصة: ' + ((err && err.message) || ''), 'error');
                return false;
            }
        }
        // لما الحجز يتحذف بالكامل (مفيش أيام تانية بنفس المفتاح) تتحذف ملاحظته معاه.
        // الموظف مسموحله بالحذف بس (القواعد)، فنحاول من أي مستخدم ونتجاهل الفشل.
        function removeAdminNoteIfOrphan(booking) {
            if (!CLOUD_ENABLED || !booking) return;
            const key = bookingNoteKey(booking);
            if (!key) return;
            if (state.bookings.some(b => bookingNoteKey(b) === key)) return; // لسه فيه أيام تانية للحجز
            delete ADMIN_NOTES[key];
            try { db.ref('adminNotes/' + key).remove().catch(() => {}); } catch (e) {}
        }

        // لقطة من قيم كل حقول الفورم (ما عدا حقول الملاحظة الخاصة) — بنستخدمها نعرف لو اللي اتغيّر الملاحظة الخاصة بس
        function formSnapshot(root, extra) {
            if (!root) return '';
            const parts = [];
            root.querySelectorAll('input, select, textarea').forEach(el => {
                if (el.name === 'adminNote' || el.name === 'psAdminNote' || el.type === 'file' || el.type === 'button' || el.type === 'submit') return;
                parts.push((el.type === 'checkbox' || el.type === 'radio') ? (el.checked ? '1' : '0') : String(el.value));
            });
            return parts.join('\u0001') + '\u0002' + (extra || '');
        }
        // محرر مباشر للملاحظة الخاصة من تفاصيل الحجز: بيكتب في adminNotes بس، من غير ما يلمس الحجز ولا يعمل إشعار
        function openBookingNoteEditor(bookingId) {
            if (!isNotesAdmin()) return;
            const b = state.bookings.find(x => String(x.id) === String(bookingId));
            if (!b) return;
            const key = bookingNoteKey(b);
            const old = document.getElementById('bookingNoteOverlay');
            if (old) old.remove();
            const cur = getAdminNote(b);
            const wrap = document.createElement('div');
            wrap.id = 'bookingNoteOverlay';
            wrap.setAttribute('style', 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,23,42,.6)');
            wrap.innerHTML = `
                <form class="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl" style="direction:rtl" autocomplete="off">
                    <h3 class="text-lg font-black text-violet-800 mb-1">🔒 ملاحظة خاصة</h3>
                    <p class="text-sm text-slate-500 mb-3 font-bold">${escapeHtml(b.companyName || '')} — للأدمن فقط، ولا يوصل بيها أي إشعار</p>
                    <textarea id="bookingNoteInput" rows="4" maxlength="${ADMIN_NOTE_MAX}" oninput="autoGrowTextarea(this)" placeholder="اكتب الملاحظة... سطر واحد أو أكثر"
                        class="w-full px-4 py-3 rounded-xl border border-violet-200 bg-violet-50 text-slate-800 font-bold outline-none focus:border-violet-500" style="resize:vertical;max-height:420px"></textarea>
                    <div class="flex gap-2 mt-5">
                        <button type="submit" id="bookingNoteSave" class="flex-1 bg-violet-700 text-white font-bold py-3 rounded-xl">حفظ</button>
                        ${cur ? '<button type="button" id="bookingNoteDel" class="px-4 bg-red-50 text-red-600 font-bold py-3 rounded-xl">حذف</button>' : ''}
                        <button type="button" id="bookingNoteCancel" class="px-4 bg-slate-100 text-slate-600 font-bold py-3 rounded-xl">إلغاء</button>
                    </div>
                </form>`;
            document.body.appendChild(wrap);
            const input = wrap.querySelector('#bookingNoteInput');
            input.value = cur;
            const close = () => wrap.remove();
            const refresh = () => {
                const dm = document.getElementById('detailsModal');
                if (dm && !dm.classList.contains('hidden')) {
                    const d = document.getElementById('modalDateTitle').dataset.date;
                    if (d) refreshDayDetails(d);
                }
            };
            wrap.querySelector('#bookingNoteCancel').addEventListener('click', close);
            const delBtn = wrap.querySelector('#bookingNoteDel');
            if (delBtn) delBtn.addEventListener('click', async () => {
                if (!confirm('حذف الملاحظة الخاصة بهذا الحجز؟')) return;
                if (await saveAdminNote(key, '')) { close(); refresh(); showToast('تم حذف الملاحظة الخاصة', 'success'); }
            });
            wrap.querySelector('form').addEventListener('submit', async (e) => {
                e.preventDefault();
                const btn = wrap.querySelector('#bookingNoteSave');
                btn.disabled = true; btn.textContent = 'جاري الحفظ...';
                const ok = await saveAdminNote(key, input.value);
                if (ok) { close(); refresh(); showToast('تم حفظ الملاحظة الخاصة', 'success'); }
                else { btn.disabled = false; btn.textContent = 'حفظ'; }
            });
            setTimeout(() => { try { input.focus(); autoGrowTextarea(input); } catch (e) {} }, 50);
        }

        function autoGrowTextarea(el) {
            if (!el) return;
            el.style.height = 'auto';
            el.style.height = Math.min(el.scrollHeight + 2, 420) + 'px';
        }
        // إظهار/إخفاء حقل الملاحظة الخاصة في الفورم وتعبئته (للأدمن بس)
        function applyAdminNoteField(form, text, groupId, fieldName) {
            const grp = document.getElementById(groupId);
            const ta = form && form[fieldName];
            if (!grp || !ta) return;
            const adm = isNotesAdmin();
            grp.classList.toggle('hidden', !adm);
            grp.style.display = adm ? '' : 'none'; // حماية إضافية: الحقل مايظهرش لغير الأدمن مهما حصل
            ta.value = adm ? (text || '') : '';
            form.dataset[fieldName + 'Orig'] = adm ? (text || '') : '';
            setTimeout(() => autoGrowTextarea(ta), 60);
        }

        // صندوق الملاحظة (للقائمة/التفاصيل): الكل يشوف النص، والأدمن يشوف أزرار تعديل/حذف
        function dayNoteBoxHtml(dateStr, withAddLink) {
            const n = getDayNote(dateStr);
            const isAdm = state.currentUserEmail === ADMIN_EMAIL;
            if (!n) {
                return (withAddLink && isAdm) ? `
                    <button type="button" onclick="openDayNoteEditor('${dateStr}')" class="w-full text-xs font-black text-[#8f753a] bg-amber-50 border border-dashed border-amber-200 rounded-xl py-2 mb-3 flex items-center justify-center gap-1.5">
                        <i data-lucide="sticky-note" class="w-3.5 h-3.5"></i> إضافة ملاحظة لهذا اليوم
                    </button>` : '';
            }
            return `
                <div class="flex items-start gap-2 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-3 py-2.5 mb-3">
                    <span class="shrink-0 leading-6">📌</span>
                    <p class="flex-1 min-w-0 text-sm font-bold leading-relaxed break-words whitespace-pre-wrap">${escapeHtml(n.text)}</p>
                    ${isAdm ? `
                        <div class="shrink-0 flex items-center gap-1">
                            <button type="button" onclick="openDayNoteEditor('${dateStr}')" class="p-1.5 rounded-lg text-[#8f753a] hover:bg-amber-100" title="تعديل الملاحظة"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                            <button type="button" onclick="deleteDayNote('${dateStr}')" class="p-1.5 rounded-lg text-red-600 hover:bg-red-100" title="حذف الملاحظة"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                        </div>` : ''}
                </div>`;
        }

        // شريط الملاحظة داخل خلية التقويم
        function dayNoteChipHtml(dateStr) {
            const n = getDayNote(dateStr);
            return n ? `<div class="day-note-chip" title="${escapeHtml(n.text)}">📌 ${escapeHtml(n.text)}</div>` : '';
        }

        function openDayNoteEditor(dateStr) {
            if (state.currentUserEmail !== ADMIN_EMAIL) { showToast('إضافة الملاحظات متاحة للأدمن فقط.', 'error'); return; }
            const old = document.getElementById('dayNoteOverlay');
            if (old) old.remove();
            const n = getDayNote(dateStr);
            const pretty = new Date(dateStr + 'T00:00:00').toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
            const wrap = document.createElement('div');
            wrap.id = 'dayNoteOverlay';
            wrap.setAttribute('style', 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,23,42,.6)');
            wrap.innerHTML = `
                <form class="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl" style="direction:rtl" autocomplete="off">
                    <h3 class="text-lg font-black text-slate-800 mb-1">📌 ملاحظة اليوم</h3>
                    <p class="text-sm text-slate-500 mb-3 font-bold">${pretty}</p>
                    <textarea id="dayNoteInput" rows="3" maxlength="300" placeholder="مثال: عيد الأضحى — إجازة رسمية"
                        class="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-slate-800 font-bold outline-none focus:border-[#A88A45]" style="resize:none"></textarea>
                    <p id="dayNoteErr" class="hidden text-xs font-bold text-red-500 mt-2"></p>
                    <div class="flex gap-2 mt-5">
                        <button type="submit" id="dayNoteSave" class="flex-1 bg-[#6E1418] text-white font-bold py-3 rounded-xl">حفظ</button>
                        ${n ? '<button type="button" id="dayNoteDel" class="px-4 bg-red-50 text-red-600 font-bold py-3 rounded-xl">حذف</button>' : ''}
                        <button type="button" id="dayNoteCancel" class="px-4 bg-slate-100 text-slate-600 font-bold py-3 rounded-xl">إلغاء</button>
                    </div>
                </form>`;
            document.body.appendChild(wrap);
            const input = wrap.querySelector('#dayNoteInput');
            input.value = n ? n.text : '';
            const errEl = wrap.querySelector('#dayNoteErr');
            const showErr = (m) => { errEl.textContent = m; errEl.classList.remove('hidden'); };
            const close = () => wrap.remove();
            wrap.querySelector('#dayNoteCancel').addEventListener('click', close);
            const delBtn = wrap.querySelector('#dayNoteDel');
            if (delBtn) delBtn.addEventListener('click', async () => { close(); await deleteDayNote(dateStr, true); });
            wrap.querySelector('form').addEventListener('submit', async (e) => {
                e.preventDefault();
                const text = input.value.trim();
                if (!text) { showErr('اكتب نص الملاحظة'); input.focus(); return; }
                const btn = wrap.querySelector('#dayNoteSave');
                btn.disabled = true; btn.textContent = 'جاري الحفظ...';
                try {
                    await db.ref('dayNotes/' + dateStr).set({ text: text, by: state.currentUserEmail, at: new Date().toISOString() });
                    close();
                    showToast('تم حفظ ملاحظة اليوم', 'success');
                } catch (err) {
                    btn.disabled = false; btn.textContent = 'حفظ';
                    showErr(err && err.code === 'PERMISSION_DENIED' ? 'مفيش صلاحية للحفظ — تأكد من تطبيق قواعد Firebase الجديدة (dayNotes).' : 'تعذر الحفظ: ' + (err && err.message || ''));
                }
            });
            setTimeout(() => { try { input.focus(); } catch (e) {} }, 50);
        }

        async function deleteDayNote(dateStr, skipConfirm) {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            if (!skipConfirm && !confirm('حذف ملاحظة هذا اليوم؟')) return;
            try {
                await db.ref('dayNotes/' + dateStr).remove();
                showToast('تم حذف الملاحظة', 'success');
            } catch (err) {
                showToast('تعذر حذف الملاحظة: ' + (err && err.message || ''), 'error');
            }
        }
        function setupWeddingSettingsListener() {
            if (!CLOUD_ENABLED) return;
            teardownWeddingSettingsListener();
            db.ref('weddingSettings').on('value', (snap) => {
                const val = snap.val();
                if (val && Array.isArray(val.packages) && Array.isArray(val.extras)) {
                    state.weddingSettings = val;
                    localStorage.setItem('hotel_wedding_settings', JSON.stringify(val));
                    if (document.getElementById('weddingPackageSelect')) populateWeddingPackageSelect();
                    const settingsModal = document.getElementById('weddingSettingsModal');
                    if (settingsModal && !settingsModal.classList.contains('hidden')) renderWeddingSettingsModal();
                    const qc = document.getElementById('quickCalcModal');
                    if (qc && !qc.classList.contains('hidden')) renderQuickCalcModal();
                    const smModal = document.getElementById('setMenusModal');
                    if (smModal && !smModal.classList.contains('hidden')) renderSetMenusModal();
                    document.querySelectorAll('.other-menu-set').forEach(sel => { const cur = sel.value; sel.innerHTML = setMenuOptionsHtml(cur); sel.value = cur; });
                    const cbModal = document.getElementById('coffeeBreaksModal');
                    if (cbModal && !cbModal.classList.contains('hidden')) renderCoffeeBreaksModal();
                    document.querySelectorAll('.other-menu-coffee').forEach(sel => { const cur = sel.value; sel.innerHTML = coffeeBreakOptionsHtml(cur); sel.value = cur; });
                }
            }, (err) => { console.warn('weddingSettings listener cancelled:', err && err.code); });
        }

        async function saveWeddingSettingsToCloud() {
            if (state.currentUserEmail !== ADMIN_EMAIL) {
                showToast('عذراً، تعديل أسعار باقات الأفراح متاح للأدمن فقط.', 'error');
                return;
            }
            try {
                await db.ref('weddingSettings').set(state.weddingSettings);
                localStorage.setItem('hotel_wedding_settings', JSON.stringify(state.weddingSettings));
                showToast('✅ تم حفظ إعدادات باقات الأفراح بنجاح', 'success');
            } catch (err) {
                showToast('حدث خطأ أثناء حفظ الإعدادات: ' + err.message, 'error');
            }
        }

        function showSync(text = "جاري المزامنة...", isError = false) {
            const status = document.getElementById('sync-status');
            const dot = document.getElementById('sync-dot');
            const label = document.getElementById('sync-text');
            status.style.display = 'flex';
            label.innerText = text;
            dot.className = isError ? "w-3 h-3 bg-red-500 rounded-full" : `w-3 h-3 rounded-full animate-pulse-soft`;
            dot.style.backgroundColor = isError ? '#ef4444' : COLOR_GOLD;
            if(!isError) setTimeout(() => status.style.display = 'none', 3000);
        }

        // توقيع ثابت للحجوزات (بترتيب مفاتيح وحجوزات ثابت وبدون _isDirty) — لمعرفة هل فيه تغيير فعلي يستدعي إعادة رسم الشاشة
        function _bookingsSignature(list) {
            const norm = (v) => {
                if (Array.isArray(v)) return v.map(norm);
                if (v && typeof v === 'object') {
                    const o = {};
                    Object.keys(v).sort().forEach(k => { if (k !== '_isDirty') o[k] = norm(v[k]); });
                    return o;
                }
                return v;
            };
            return JSON.stringify(
                list.map(norm).sort((x, y) => String(x.id) < String(y.id) ? -1 : String(x.id) > String(y.id) ? 1 : 0)
            );
        }

        async function syncToCloud(isSilent = false) {
            if (!CLOUD_ENABLED) return;

            // لو في مزامنة جارية، ضع علامة "ينتظر" واخرج
            if (state.isSyncing) {
                state._syncPending = true;
                return;
            }

            state.isSyncing = true; updateFbStatusDot();
            state._syncPending = false;
            if (!isSilent) showSync("جاري المزامنة مع السحابة...");

            // سجّل نسخة العمليات الحالية قبل أي fetch
            const opsVersionAtStart = state._opsVersion;

            try {
                const dirtyBookings     = state.bookings.filter(b => b._isDirty);
                const pendingDels       = [...state.pendingDeletions];
                // الزائر للقراءة فقط: لا يُسمح له بأي رفع (والقواعد تمنعه أيضًا من جهة السيرفر)
                const hasPendingChanges = !isGuest() && (dirtyBookings.length > 0 || pendingDels.length > 0);

                const serverData = await fetchCloudSnapshot();

                // *** الفحص الأساسي لحل مشكلة الـ race condition ***
                // لو تغيّرت نسخة العمليات أثناء القراءة (يعني جاء حذف/تعديل جديد)
                // نوقف هذه الدورة ونبدأ دورة جديدة بالبيانات المحدّثة
                if (state._opsVersion !== opsVersionAtStart) {
                    state.isSyncing = false; updateFbStatusDot();
                    state._syncPending = true;
                    setTimeout(() => syncToCloud(isSilent), 500);
                    return;
                }

                const serverBookings = serverData.bookings || [];
                const serverLogs     = serverData.logs     || [];

                let finalBookings;

                if (hasPendingChanges) {
                    const bookingsMap = new Map(serverBookings.map(b => [String(b.id), b]));
                    dirtyBookings.forEach(b => {
                        const clean = { ...b };
                        delete clean._isDirty;
                        bookingsMap.set(String(b.id), clean);
                    });
                    pendingDels.forEach(id => bookingsMap.delete(String(id)));
                    finalBookings = Array.from(bookingsMap.values());

                    await pushCloudSnapshot(
                        finalBookings,
                        mergeLogs(state.activityLogs, serverLogs)
                    );

                    // فحص ثالث بعد الكتابة — لو حصل تغيير أثناء الكتابة، لا تُحدّث state
                    if (state._opsVersion !== opsVersionAtStart) {
                        state.isSyncing = false; updateFbStatusDot();
                        state._syncPending = true;
                        setTimeout(() => syncToCloud(isSilent), 800);
                        return;
                    }

                } else {
                    finalBookings = serverBookings;
                }

                const localCleanCount = state.bookings.filter(b => !b._isDirty).length;
                if (finalBookings.length === 0 && localCleanCount > 0 && pendingDels.length === 0) {
                    throw new Error('السيرفر رجّع بيانات فارغة بشكل غير متوقع — تم إلغاء التحديث للحفاظ على البيانات');
                }

                const prevIds   = new Set(state.bookings.filter(b => !b._isDirty).map(b => String(b.id)));
                const newIds    = new Set(finalBookings.map(b => String(b.id)));
                const pendingDelSet = new Set(pendingDels.map(String));

                // الحجز متعدد الأيام (كل يوم سجل مستقل بنفس الـ groupId) = إشعار واحد للحجز مش إشعار لكل يوم (عرض فقط)
                const _newGroupDays = new Map();
                finalBookings.forEach(b => {
                    if (!prevIds.has(String(b.id)) && !dirtyBookings.find(d => String(d.id) === String(b.id))) {
                        const _gk = String(b.groupId || String(b.id).split('_d')[0]);
                        if (!_newGroupDays.has(_gk)) _newGroupDays.set(_gk, []);
                        _newGroupDays.get(_gk).push(b);
                    }
                });
                _newGroupDays.forEach(_gDays => {
                    _gDays.sort((x, y) => String(x.startDate || '').localeCompare(String(y.startDate || '')));
                    const b = _gDays[0];
                    {
                        if (_isArchiveSuppressed(b)) return; // أرشفة/استعادة شهر كامل: إشعار واحد للشهر بدل إشعار لكل حجز
                        const _fdN = d => d ? d.split('-').reverse().join('/') : '';
                        const _lastDay = _gDays[_gDays.length - 1].startDate;
                        const _dateTxt = (_gDays.length > 1 && _lastDay && _lastDay !== b.startDate)
                            ? `من ${_fdN(b.startDate)} إلى ${_fdN(_lastDay)}`
                            : `بتاريخ ${_fdN(b.startDate)}`;
                        let _addedByEmail = b.createdBy || '';
                        if (!_addedByEmail) {
                            // لو الحجز لأي سبب من غير createdBy، ندور على أقرب سجل "إضافة/تعديل" مطابق بنفس رقم الحجز أو التاريخ
                            const _addLogsForCompany = serverLogs
                                .filter(l => (l.type === 'إضافة' || l.type === 'تعديل') && l.company === b.companyName)
                                .sort((x, y) => new Date(y.isoTimestamp || 0) - new Date(x.isoTimestamp || 0));
                            const _addLogMatch = _addLogsForCompany.find(l => l.bookingId && l.bookingId === b.id)
                                || _addLogsForCompany.find(l => l.startDate && l.startDate === b.startDate)
                                || _addLogsForCompany[0];
                            _addedByEmail = (_addLogMatch && _addLogMatch.user) || '';
                        }
                        const _addedByName = (_addedByEmail.split('@')[0]) || 'مستخدم آخر';
                        addNotification(`حجز جديد من ${_addedByName}: ${b.companyName} - ${_dateTxt}`, 'add', b.startDate);
                        showToast(`حجز جديد من ${_addedByName} - ${b.companyName} - ${_dateTxt}`, 'success', b.startDate);
                    }
                });
                state.bookings.filter(b => !b._isDirty).forEach(b => {
                    if (!newIds.has(String(b.id)) && !pendingDelSet.has(String(b.id))) {
                        if (_isArchiveSuppressed(b)) return; // أرشفة/استعادة شهر كامل: إشعار واحد للشهر بدل إشعار لكل حجز
                        const _delLogsAll = serverLogs
                            .filter(l => l.type === 'حذف')
                            .sort((x, y) => new Date(y.isoTimestamp || 0) - new Date(x.isoTimestamp || 0));
                        const _delLogsForCompany = _delLogsAll.filter(l => l.company === b.companyName);
                        // نفضّل تطابق دقيق بمعرّف الحجز (حتى لو اسم الشركة اتغيّر قبل الحذف)، وبعده التاريخ، وبس لو مفيش تطابق دقيق نرجع لأحدث سجل بنفس اسم الشركة (سجلات قديمة قبل إضافة الحقول دي)
                        const _delLogMatch = _delLogsAll.find(l => l.bookingId && String(l.bookingId) === String(b.id))
                            || _delLogsForCompany.find(l => l.startDate && l.startDate === b.startDate)
                            || _delLogsForCompany[0];
                        const _deletedByName = (((_delLogMatch && _delLogMatch.user) || '').split('@')[0]) || 'مستخدم آخر';
                        const _byPart = isGuest() ? '' : ` بواسطة ${_deletedByName}`; // الزائر لا يقرأ السجلات فلا يمكن معرفة الاسم
                        addNotification(`تم حذف حجز${_byPart}: ${b.companyName} - بتاريخ ${b.startDate ? b.startDate.split('-').reverse().join('/') : ''}`, 'delete', b.startDate);
                        showToast(`تم حذف حجز${_byPart} - ${b.companyName} - بتاريخ ${b.startDate ? b.startDate.split('-').reverse().join('/') : ''}`, 'error', b.startDate);
                    }
                });

                // نقل أو تعديل حجز على جهاز تاني (نفس الرقم): إشعار + رسالة (عرض فقط — ما بيغيّرش في البيانات)
                try {
                    const _dirtyIdSet = new Set(dirtyBookings.map(d => String(d.id)));
                    const _prevById = new Map(state.bookings.filter(b => !b._isDirty).map(b => [String(b.id), b]));
                    const _EDIT_FIELDS = [['companyName', 'اسم الشركة'], ['hallId', 'القاعة'], ['startTime', 'الوقت'], ['endTime', 'الوقت'],
                                          ['phone', 'الهاتف'], ['employee', 'القائم بالحجز'], ['notes', 'الملاحظات']];
                    const _moved = [], _edited = [], _seenGroups = new Set();
                    finalBookings.forEach(b => {
                        const o = _prevById.get(String(b.id));
                        if (!o || _dirtyIdSet.has(String(b.id))) return;
                        if (o.startDate && b.startDate && o.startDate !== b.startDate) {
                            _moved.push({ b: b, oldDate: o.startDate });
                            return;
                        }
                        const changed = [];
                        _EDIT_FIELDS.forEach(f => {
                            if (String(o[f[0]] == null ? '' : o[f[0]]).trim() !== String(b[f[0]] == null ? '' : b[f[0]]).trim() && !changed.includes(f[1])) changed.push(f[1]);
                        });
                        if (JSON.stringify(o.photoshoot || null) !== JSON.stringify(b.photoshoot || null)) changed.push('السعر/المدفوع');
                        if (!changed.length) return;
                        // الحجز متعدد الأيام بيتعدّل كل أيامه مع بعض: إشعار واحد للمجموعة
                        const gk = String(b.groupId || String(b.id).split('_d')[0]);
                        if (_seenGroups.has(gk)) return;
                        _seenGroups.add(gk);
                        _edited.push({ b: b, changed: changed });
                    });
                    const _fd = d => d ? d.split('-').reverse().join('/') : '';
                    const _byOf = (type, company) => {
                        if (isGuest()) return '';
                        const lg = serverLogs.filter(l => l.type === type && l.company === company)
                            .sort((x, y) => new Date(y.isoTimestamp || 0) - new Date(x.isoTimestamp || 0));
                        const nm = (((lg[0] && lg[0].user) || '').split('@')[0]);
                        return nm ? ` بواسطة ${nm}` : '';
                    };
                    if (_moved.length > 3) {
                        addNotification(`تم نقل ${_moved.length} حجوزات إلى تواريخ أخرى`, 'add');
                    } else {
                        _moved.forEach(m => {
                            const _txt = `تم نقل حجز${_byOf('نقل', m.b.companyName)}: ${m.b.companyName} - من ${_fd(m.oldDate)} إلى ${_fd(m.b.startDate)}`;
                            addNotification(_txt, 'add', m.b.startDate);
                            showToast(_txt, 'success', m.b.startDate);
                        });
                    }
                    if (_edited.length > 3) {
                        addNotification(`تم تعديل ${_edited.length} حجوزات`, 'add');
                    } else {
                        _edited.forEach(m => {
                            const _txt = `تم تعديل حجز${_byOf('تعديل', m.b.companyName)}: ${m.b.companyName} - بتاريخ ${_fd(m.b.startDate)} (${m.changed.join('، ')})`;
                            addNotification(_txt, 'add', m.b.startDate);
                            showToast(_txt, 'success', m.b.startDate);
                        });
                    }
                } catch (e) { console.warn('move/edit notification failed', e); }


                const finalLogs  = mergeLogs(state.activityLogs, serverLogs);
                const _bookingsUnchanged = _bookingsSignature(state.bookings) === _bookingsSignature(finalBookings);
                state.bookings          = finalBookings;   
                state.pendingDeletions  = [];
                state.activityLogs      = finalLogs;

                localStorage.setItem('hotel_deleted_ids', JSON.stringify([]));
                saveLocalStateOnly();

                if (!_bookingsUnchanged && !(state.view === 'hall_detail' && state.activeTab === 'form')) {
                    render();
                    const modal = document.getElementById('detailsModal');
                    if (!modal.classList.contains('hidden')) {
                        const dateTitle = document.getElementById('modalDateTitle').dataset.date;
                        if (dateTitle) refreshDayDetails(dateTitle);
                    }
                }

                if (!isSilent) showSync("تمت المزامنة بنجاح ✓");

            } catch (e) {
                console.error("Sync Error:", e);
                const denied = e && (e.code === 'PERMISSION_DENIED' || /permission_denied/i.test(e.message || ''));
                if (denied && state.isLoggedIn) {
                    // الحساب اتوقف/اتحذف من المدير (أو الجلسة لم تعد صالحة) → خروج فوري
                    state.isSyncing = false; updateFbStatusDot();
                    showToast('تم إيقاف حسابك أو انتهت صلاحية الدخول. سيتم تسجيل خروجك.', 'error');
                    setTimeout(() => logout(true), 1000);
                    return;
                }
                if (!isSilent) showSync("فشل المزامنة: " + e.message, true);
            }

            state.isSyncing = false; updateFbStatusDot();
            if (!isSilent) setTimeout(() => document.getElementById('sync-status').style.display = 'none', 3000);

            // لو في طلب مزامنة معلّق، شغّله الآن
            if (state._syncPending) {
                state._syncPending = false;
                setTimeout(() => syncToCloud(true), 300);
            }
        }

        // دمج سجل العمليات (محلي + سيرفر):
        // - الترتيب بالـ isoTimestamp (الأحدث أولاً). الترتيب القديم كان بحقل date العربي (تواريخ بأرقام عربية) فبيتحول
        //   لـ Invalid Date ومبيرتّبش — فسجلات الجهاز المحلية القديمة كانت بتسبق سجلات السيرفر الأحدث وتطردها من الحد الأقصى،
        //   وبعدين أول حفظ من الجهاز ده كان بيمسح سجلات غيره من السيرفر (فاسم اللي حذف/عدّل كان بيضيع من الإشعارات).
        // - مفتاح منع التكرار بقى فيه النوع ورقم الحجز والمستخدم والوقت الدقيق، بدل (الوقت + التاريخ + اسم الشركة) بس،
        //   عشان "حذف يوم" و"تعديل" لنفس الشركة في نفس الثانية ما يبقوش نفس السجل.
        const LOGS_MAX = 200;
        function mergeLogs(localLogs, serverLogs) {
            const seen = new Set();
            const out = [];
            [...(localLogs || []), ...(serverLogs || [])].forEach(l => {
                if (!l) return;
                const k = [l.isoTimestamp || ((l.date || '') + '|' + (l.time || '')), l.type || '', l.company || '', l.bookingId || '', l.user || ''].join('|');
                if (seen.has(k)) return;
                seen.add(k);
                out.push(l);
            });
            const ts = l => { const n = Date.parse(l.isoTimestamp || ''); return isNaN(n) ? 0 : n; };
            return out.sort((a, b) => ts(b) - ts(a)).slice(0, LOGS_MAX);
        }

        async function loadFromCloud(isSilent = false) {
            await syncToCloud(isSilent);
        }

        // ─── الاشتراك اللحظي في تحديثات السحابة ─────────────────────────
        // يحل محل "تحميل مرة واحدة + فحص دوري كل SYNC_INTERVAL": بدل السؤال عن
        // وجود تحديث كل عدة ثوانٍ، نستمع مباشرة لتغيّر meta/updatedAt في Firebase،
        // فتتم المزامنة فوراً عند أي تغيير حقيقي فقط (من نفس المستخدم على جهاز آخر
        // أو من مستخدم آخر)، مع تجاهل الأصداء الناتجة عن كتابتنا نحن أنفسنا.
        // ─── إشعار واحد لأرشفة/استعادة شهر كامل ─────────────────────────
        // الأدمن بيكتب علامة صغيرة في meta/archiveEvent لما يأرشف أو يستعيد شهر، وكل جهاز بيسمعها
        // ويطلّع إشعار واحد بدل إشعار لكل حجز، ويكتم إشعارات الحجوزات الفردية لنفس الشهر لمدة قصيرة.
        const ARCHIVE_EVENT_MAX_AGE_MS = 24 * 60 * 60 * 1000; // أقدم من كده ما نعلنش عنه
        const ARCHIVE_SUPPRESS_MS = 2 * 60 * 1000;           // مدة كتم إشعارات الحجوزات الفردية للشهر
        const _archiveSuppress = {};                          // monthKey -> وقت انتهاء الكتم

        function _isArchiveSuppressed(b) {
            try {
                const until = _archiveSuppress[monthKeyOf(b.startDate)];
                return !!until && Date.now() < until;
            } catch (e) { return false; }
        }

        // كتابة العلامة (من غير await: لو النت قاطع ما نعطّلش الأرشفة/الاستعادة، وترتيب الكتابة محفوظ)
        function _writeArchiveEvent(type, monthKey, label, count) {
            try {
                db.ref('meta/archiveEvent').set({
                    type: type,
                    monthKey: monthKey,
                    label: label || monthKeyLabel(monthKey),
                    count: count || 0,
                    by: state.currentUserEmail || '',
                    at: firebase.database.ServerValue.TIMESTAMP
                }).catch(() => {});
            } catch (e) {}
        }

        function _onArchiveEvent(snap) {
            const ev = snap.val();
            if (!ev || !ev.monthKey || !ev.at) return;
            if (ev.type !== 'archive' && ev.type !== 'restore') return;
            // نفس العلامة ما تتعلنش مرتين على نفس الجهاز
            const evId = ev.type + '|' + ev.monthKey + '|' + ev.at;
            let last = null;
            try { last = localStorage.getItem('hotel_last_archive_event'); } catch (e) {}
            if (last === evId) return;
            try { localStorage.setItem('hotel_last_archive_event', evId); } catch (e) {}
            // علامة قديمة (أكتر من 24 ساعة) نتجاهلها، عشان جهاز جديد ما يعلنش عن أرشفة قديمة
            const age = (Date.now() + _serverOffset) - Number(ev.at);
            if (!(age >= -60000 && age <= ARCHIVE_EVENT_MAX_AGE_MS)) return;

            _archiveSuppress[ev.monthKey] = Date.now() + ARCHIVE_SUPPRESS_MS;

            const label = ev.label || monthKeyLabel(ev.monthKey);
            const who = String(ev.by || '').split('@')[0];
            const byPart = who ? ` بواسطة ${who}` : '';
            const cntPart = ev.count ? ` (${ev.count} حجز)` : '';
            const isArchive = ev.type === 'archive';
            const text = isArchive
                ? `تم أرشفة شهر ${label}${cntPart}${byPart}`
                : `تمت استعادة حجوزات شهر ${label} من الأرشيف${cntPart}${byPart}`;
            addNotification(text, isArchive ? 'delete' : 'add');
            // اللي عمل العملية شايف رسالة النجاح بتاعته، فما نكرّرش الـ Toast على جهازه
            if (ev.by !== state.currentUserEmail) showToast(text, 'success');
        }

        function setupRealtimeSync() {
            if (!CLOUD_ENABLED) return;
            // نشيل أي اشتراك سابق أولاً (idempotent) — يمنع تراكم أكثر من listener
            // على نفس المسار لو الدالة دي اتنادت أكتر من مرة بدون teardown بينهم
            // (مثال: قفل وفتح التطبيق بالبصمة عدة مرات في نفس الجلسة)
            teardownRealtimeSync();
            db.ref('meta/updatedAt').on('value', (snap) => {
                const newVal = snap.val();
                if (newVal === _lastKnownUpdatedAt) return; // نفس القيمة (غالباً صدى كتابتنا) — تجاهل
                _lastKnownUpdatedAt = newVal;
                if (state.isSyncing) {
                    state._syncPending = true;
                    return;
                }
                syncToCloud(true);
            });
            db.ref('meta/archiveEvent').on('value', _onArchiveEvent, () => {});
            startPresence();      // تسجيل أني متصل الآن
            startOnlineWatch();   // متابعة قائمة المتصلين (كل الموظفين)
            startChat();          // الشات (الموظفين فقط)
            startGroupChat();     // الشات العام (الموظفين + الزائرين)
        }

        function teardownRealtimeSync() {
            db.ref('meta/updatedAt').off('value');
            db.ref('meta/archiveEvent').off('value');
            db.ref('presence').off('value');
        }

        // ─── المتصلون الآن (Presence) ───────────────────────────────────
        // كل جلسة مفتوحة (موظف أو زائر) بتكتب عقدة صغيرة في presence/<مفتاح عشوائي>،
        // وبتتشال تلقائيًا من Firebase بمجرد قطع الاتصال (onDisconnect) أو خروج المستخدم.
        // الأدمن بس هو اللي بيقرأ القائمة. كل اتصال كمان بيتسجّل في sessionLogs (دخول/خروج).
        let _presenceKey = null;
        let _presenceConnHandler = null;
        let _sessionLogKey = null;
        let _onlineSessions = [];

        // ─── Heartbeat: lastActive بيتحدّث بس لما المستخدم يتفاعل فعلًا ───
        // لو الصفحة اتجمدت أو التاب مفتوح من غير استخدام، الحقل بيقف والأدمن يشوفه "خامل".
        const PRESENCE_IDLE_MS = 3 * 60 * 1000;   // أكتر من كده بدون نشاط = خامل
        const PRESENCE_BEAT_MS = 60 * 1000;       // فاصل الـ heartbeat
        let _presenceLastActivity = Date.now();
        let _presenceBeatTimer = null;

        // ─── الغياب عن التطبيق (تطبيق الأندرويد / متصفح الموبايل فقط) ───
        // لو الصفحة اتخفت (التطبيق راح للخلفية أو الشاشة اتقفلت) لأكتر من الوقت ده، بنشيل الجلسة
        // من "المتصلين الآن" فورًا بدل ما تستنى انقطاع الاتصال (اللي مبيحصلش والتطبيق شغال في الخلفية).
        // وبترجع تظهر تاني أول ما المستخدم يفتح التطبيق. الكمبيوتر مش متأثر (بيفضل على منطق الخمول).
        const PRESENCE_AWAY_MS = 45 * 1000;
        let _presenceAway = false;
        let _presenceAwayTimer = null;
        let _serverOffset = 0;
        let _serverOffsetBound = false;

        ['click', 'keydown', 'touchstart', 'mousemove', 'scroll'].forEach(function (evt) {
            document.addEventListener(evt, function () { _presenceLastActivity = Date.now(); }, { passive: true });
        });
        document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'visible') {
                _presenceComeBack();
                _presenceLastActivity = Date.now();
                _presenceBeat(true);
            } else if (_presenceAwayApplies()) {
                if (_presenceAwayTimer) clearTimeout(_presenceAwayTimer);
                _presenceAwayTimer = setTimeout(_presenceGoAway, PRESENCE_AWAY_MS);
            }
        });

        function _presenceBeat(force) {
            const ref = _presenceRef();
            if (!ref || !auth.currentUser || _presenceAway) return;
            if (_presenceOnline) _touchLastLog();
            if (!force && (Date.now() - _presenceLastActivity) > PRESENCE_IDLE_MS) return; // خامل: ما نكتبش
            ref.child('lastActive').set(firebase.database.ServerValue.TIMESTAMP).catch(() => {});
        }

        function _presenceRef() { return _presenceKey ? db.ref('presence/' + _presenceKey) : null; }

        function _presenceAwayApplies() { return !!_presenceKey && _detectDevice() !== 'pc'; }

        // المستخدم سايب التطبيق: نشيله من المتصلين ونسجّل وقت خروجه
        function _presenceGoAway() {
            _presenceAwayTimer = null;
            if (document.visibilityState === 'visible') return; // رجع قبل ما الوقت يخلص
            const ref = _presenceRef();
            if (!ref || _presenceAway) return;
            _presenceAway = true;
            ref.remove().catch(() => {});
            if (_sessionLogKey) {
                db.ref('sessionLogs/' + _sessionLogKey).update({ logoutAt: firebase.database.ServerValue.TIMESTAMP }).catch(() => {});
            }
        }

        // المستخدم رجع للتطبيق: نلغي المؤقت ونرجّعه للمتصلين (ويكمّل على نفس سطر سجل الدخول لو الغياب قصير)
        function _presenceComeBack() {
            if (_presenceAwayTimer) { clearTimeout(_presenceAwayTimer); _presenceAwayTimer = null; }
            if (!_presenceAway) return;
            _presenceAway = false;
            if (_presenceOnline && _presenceRef()) _publishPresence();
        }

        // ─── دمج الاتصالات القصيرة: لو نفس الحساب رجع في خلال دقيقتين يكمل على نفس سطر سجل الدخول ───
        // (انقطاع النت لحظة / الخلفية والأمامية / فتح التطبيق من إشعار كانت بتعمل سطر جديد كل مرة)
        const SESSLOG_REUSE_MS = 2 * 60 * 1000;
        const SESSLOG_LS_KEY = 'hotel_last_session_log';
        let _presenceOnline = false;
        function _readLastLog() { try { return JSON.parse(localStorage.getItem(SESSLOG_LS_KEY) || 'null'); } catch (e) { return null; } }
        function _saveLastLog(k, uid) { try { localStorage.setItem(SESSLOG_LS_KEY, JSON.stringify({ k: k, u: uid, t: Date.now() })); } catch (e) {} }
        function _touchLastLog() {
            const o = _readLastLog();
            if (o && _sessionLogKey && o.k === _sessionLogKey) _saveLastLog(o.k, o.u);
        }
        document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden' && _presenceOnline) _touchLastLog(); });
        window.addEventListener('pagehide', function () { if (_presenceOnline) _touchLastLog(); });

        // نوع الجهاز اللي دخل منه المستخدم (بيتسجل في presence و sessionLogs ويظهر للأدمن)
        // app = تطبيق الأندرويد (WebView) · mobile = متصفح موبايل/تابلت · pc = كمبيوتر
        function _detectDevice() {
            try {
                if (hasAndroidBiometricBridge() || /;\s*wv\)/i.test(navigator.userAgent || '')) return 'app';
                if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')) return 'mobile';
            } catch (e) {}
            return 'pc';
        }
        function _deviceLabel(code) {
            return code === 'app' ? '📱 تطبيق' : code === 'mobile' ? '📱 موبايل' : code === 'pc' ? '💻 كمبيوتر' : '';
        }

        // وصف مختصر للجهاز (المتصفح + النظام، أو موديل الموبايل لو متاح) — بيظهر في قايمة المتصلين فقط
        let _uaModel = '';
        try {
            if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
                navigator.userAgentData.getHighEntropyValues(['model']).then(function (v) { _uaModel = (v && v.model) || ''; }).catch(function () {});
            }
        } catch (e) {}
        function _detectDeviceInfo() {
            try {
                const ua = navigator.userAgent || '';
                let browser = '';
                if (/Edg\//.test(ua)) browser = 'Edge';
                else if (/OPR\/|Opera/.test(ua)) browser = 'Opera';
                else if (/SamsungBrowser/.test(ua)) browser = 'Samsung Internet';
                else if (/Firefox|FxiOS/.test(ua)) browser = 'Firefox';
                else if (/Chrome|CriOS/.test(ua)) browser = 'Chrome';
                else if (/Safari/.test(ua)) browser = 'Safari';
                let os = '';
                if (/Windows/.test(ua)) os = 'Windows';
                else if (/iPhone|iPod/.test(ua)) os = 'iPhone';
                else if (/iPad/.test(ua)) os = 'iPad';
                else if (/Android/.test(ua)) os = 'Android';
                else if (/Mac OS X|Macintosh/.test(ua)) os = 'Mac';
                else if (/Linux|X11/.test(ua)) os = 'Linux';
                let model = '';
                if (os === 'Android') {
                    const m = ua.match(/Android [\d.]+;\s*([^;)]+)/);
                    model = (_uaModel || (m && m[1]) || '').replace(/\s*Build\/.*/i, '').trim();
                    if (/^(K|Mobile|wv)$/i.test(model)) model = '';
                }
                const dev = _detectDevice();
                let parts;
                if (dev === 'pc') parts = [browser, os];
                else if (dev === 'app') parts = [model || os];
                else parts = [model || os, browser];
                return parts.filter(Boolean).join(' · ').slice(0, 40);
            } catch (e) { return ''; }
        }
        function _sessDeviceText(s) {
            const base = _deviceLabel(s && s.device);
            if (!base) return '';
            return s.info ? base + ' · ' + String(s.info).slice(0, 40) : base;
        }

        function _publishPresence() {
            const ref = _presenceRef();
            const u = auth.currentUser;
            if (!ref || !u) return;
            const TS = firebase.database.ServerValue.TIMESTAMP;
            const email = isGuest() ? '' : state.currentUserEmail;
            const gname = isGuest() ? getGuestName() : '';
            const DEV = _detectDevice();
            const INFO = _detectDeviceInfo();
            // لو القواعد رفضت حقل إضافي (الوصف/الجهاز/الاسم) نرجع تدريجيًا للشكل الأقدم عشان التسجيل ما يتعطلش
            const _setOptName = (r, base) => {
                const withName = gname ? Object.assign({}, base, { name: gname }) : base;
                return (INFO ? r.set(Object.assign({}, withName, { device: DEV, info: INFO })) : Promise.reject(new Error('no info')))
                    .catch(() => r.set(Object.assign({}, withName, { device: DEV })))
                    .catch(() => r.set(withName))
                    .catch(() => gname ? r.set(base) : Promise.reject(new Error('presence write rejected')));
            };

            // سجل جديد (وقت الدخول الآن)، أو استكمال آخر سجل لنفس الحساب لو الانقطاع أقل من دقيقتين
            const newLog = () => {
                const k = db.ref('sessionLogs').push().key;
                return _setOptName(db.ref('sessionLogs/' + k), { uid: u.uid, email: email, guest: isGuest(), loginAt: TS })
                    .then(() => ({ key: k }), err => { console.warn('sessionLog failed:', err && err.code); return { key: k }; });
            };
            const prev = _readLastLog();
            const canReuse = !!(prev && prev.k && prev.u === u.uid && (Date.now() - prev.t) < SESSLOG_REUSE_MS);
            const logP = canReuse
                ? (INFO ? db.ref('sessionLogs/' + prev.k).update({ logoutAt: null, device: DEV, info: INFO }) : Promise.reject(new Error('no info')))
                    .catch(() => db.ref('sessionLogs/' + prev.k).update({ logoutAt: null, device: DEV }))
                    .catch(() => db.ref('sessionLogs/' + prev.k).update({ logoutAt: null }))
                    .then(() => {
                        if (gname) db.ref('sessionLogs/' + prev.k + '/name').set(gname).catch(() => {});
                        return { key: prev.k };
                    })
                    .catch(() => newLog()) // السجل القديم مش موجود/مرفوض: نفتح سطر جديد
                : newLog();

            logP.then(r => {
                const logKey = r.key;
                _sessionLogKey = logKey;
                _saveLastLog(logKey, u.uid);
                const logRef = db.ref('sessionLogs/' + logKey);
                // وقت الخروج بيتكتب تلقائيًا عند قطع الاتصال
                logRef.onDisconnect().update({ logoutAt: TS }).catch(() => {});
                const _pBase = { uid: u.uid, email: email, guest: isGuest(), since: TS, logId: logKey };
                ref.onDisconnect().remove()
                    .then(() => _setOptName(ref, _pBase))
                    .then(() => _presenceBeat(true))
                    .catch(err => console.warn('presence failed:', err && err.code));
            });
        }

        function startPresence() {
            if (!CLOUD_ENABLED || !state.isLoggedIn) return;
            if (_presenceConnHandler) return; // شغّال بالفعل — نمنع تسجيل دخول مكرر لنفس الجلسة
            if (!_presenceKey) _presenceKey = db.ref('presence').push().key;
            const connRef = db.ref('.info/connected');
            _presenceConnHandler = (snap) => {
                if (snap.val() === true) { _presenceOnline = true; if (!_presenceAway) _publishPresence(); }
                else { _touchLastLog(); _presenceOnline = false; }
            };
            connRef.on('value', _presenceConnHandler);
            if (!_serverOffsetBound) {
                _serverOffsetBound = true;
                db.ref('.info/serverTimeOffset').on('value', (snap) => { _serverOffset = snap.val() || 0; });
            }
            if (!_presenceBeatTimer) _presenceBeatTimer = setInterval(() => _presenceBeat(false), PRESENCE_BEAT_MS);
        }

        function stopPresence() {
            const ref = _presenceRef();
            if (_presenceConnHandler) {
                db.ref('.info/connected').off('value', _presenceConnHandler);
                _presenceConnHandler = null;
            }
            if (_presenceBeatTimer) { clearInterval(_presenceBeatTimer); _presenceBeatTimer = null; }
            if (_presenceAwayTimer) { clearTimeout(_presenceAwayTimer); _presenceAwayTimer = null; }
            _presenceAway = false;
            _presenceOnline = false;
            try { localStorage.removeItem(SESSLOG_LS_KEY); } catch (e) {}
            if (ref) ref.remove().catch(() => {});
            if (_sessionLogKey) {
                // خروج يدوي: نسجّل وقت الخروج الآن ونلغي تسجيل الخروج التلقائي عند قطع الاتصال
                const logRef = db.ref('sessionLogs/' + _sessionLogKey);
                logRef.onDisconnect().cancel().catch(() => {});
                logRef.update({ logoutAt: firebase.database.ServerValue.TIMESTAMP }).catch(() => {});
                _sessionLogKey = null;
            }
            _presenceKey = null;
        }

        // ─── سجل الدخول (للأدمن): من / إلى / التاريخ لكل مستخدم ───────────
        function _fmtLogDate(ms) { return new Date(ms).toLocaleDateString('ar-EG', { year: 'numeric', month: '2-digit', day: '2-digit' }); }
        function _fmtLogTime(ms) { return new Date(ms).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }); }
        function _fmtLogDuration(a, b) {
            const m = Math.max(0, Math.round((b - a) / 60000));
            if (m < 1) return 'أقل من دقيقة';
            const h = Math.floor(m / 60), r = m % 60;
            return h ? `${h} س ${r} د` : `${r} د`;
        }

        // ─── حذف سجلات الدخول (للأدمن): تحديد واحد أو أكتر، أو حذف الكل ───
        // ملاحظة: لو اتمسح سجل جلسة لسه متصلة، وقت خروجها مش هيتسجل (الرولز بترفض الكتابة على سجل ناقص) — مفيش ضرر على المستخدم.
        let _slRows = [];
        const _slSelected = new Set();

        function _slUpdateBar() {
            const n = _slSelected.size;
            const btn = document.getElementById('slDelSel');
            if (btn) { btn.textContent = 'حذف المحدد (' + n + ')'; btn.disabled = n === 0; }
            const all = document.getElementById('slAll');
            if (all) all.checked = _slRows.length > 0 && n === _slRows.length;
        }
        function _slToggle(id, on) {
            if (on) _slSelected.add(id); else _slSelected.delete(id);
            // نفس السجل ممكن يكون ظاهر في الجدول وفي الكارت: نزامن الاتنين
            document.querySelectorAll('.sl-cb').forEach(el => { if (el.dataset.id === id) el.checked = !!on; });
            _slUpdateBar();
        }
        function _slToggleAll(on) {
            _slSelected.clear();
            if (on) _slRows.forEach(r => _slSelected.add(r.id));
            document.querySelectorAll('.sl-cb').forEach(el => { el.checked = !!on; });
            _slUpdateBar();
        }
        async function deleteSelectedSessionLogs() {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            const ids = Array.from(_slSelected);
            if (!ids.length) return;
            const live = _slRows.filter(r => r.live && _slSelected.has(r.id)).length;
            if (!confirm('حذف ' + ids.length + ' سجل نهائيًا؟' + (live ? '\n(منهم ' + live + ' جلسة متصلة حاليًا — وقت خروجها مش هيتسجل)' : '') + '\nالحذف لا يمكن التراجع عنه.')) return;
            const upd = {};
            ids.forEach(id => { upd['sessionLogs/' + id] = null; });
            try {
                await db.ref().update(upd);
                showToast('تم حذف ' + ids.length + ' سجل', 'success');
            } catch (err) {
                showToast('تعذر الحذف: ' + (err && err.code === 'PERMISSION_DENIED' ? 'حدّث قواعد Firebase أولًا' : ((err && (err.code || err.message)) || '')), 'error');
            }
            loadSessionLogs();
        }
        async function deleteAllSessionLogs() {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            const live = _slRows.filter(r => r.live).length;
            if (!confirm('حذف كل سجلات الدخول نهائيًا (حتى الأقدم من آخر 200 المعروضة)؟' + (live ? '\nمنها ' + live + ' جلسة متصلة حاليًا — وقت خروجها مش هيتسجل.' : '') + '\nالحذف لا يمكن التراجع عنه.')) return;
            try {
                await db.ref('sessionLogs').remove();
                showToast('تم حذف كل سجلات الدخول', 'success');
            } catch (err) {
                showToast('تعذر الحذف: ' + (err && err.code === 'PERMISSION_DENIED' ? 'حدّث قواعد Firebase أولًا' : ((err && (err.code || err.message)) || '')), 'error');
            }
            loadSessionLogs();
        }

        async function loadSessionLogs() {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            const body = document.getElementById('sessionLogsBody');
            const cards = document.getElementById('sessionLogsCards');
            if (!body) return;
            body.innerHTML = '<tr><td colspan="7" class="text-center text-slate-400 py-4">جاري التحميل...</td></tr>';
            if (cards) cards.innerHTML = '<div class="text-center text-slate-400 py-4 text-sm">جاري التحميل...</div>';
            try {
                const snap = await db.ref('sessionLogs').orderByKey().limitToLast(200).once('value');
                const val = snap.val() || {};
                const liveIds = new Set(_onlineSessions.map(x => x.logId).filter(Boolean));
                const rows = Object.keys(val).map(k => Object.assign({ id: k }, val[k])).filter(r => r.loginAt)
                    .sort((a, b) => b.loginAt - a.loginAt);
                if (!rows.length) {
                    _slRows = []; _slSelected.clear(); _slUpdateBar();
                    body.innerHTML = '<tr><td colspan="7" class="text-center text-slate-400 py-4">لا توجد سجلات بعد</td></tr>';
                    if (cards) cards.innerHTML = '<div class="text-center text-slate-400 py-4 text-sm">لا توجد سجلات بعد</div>';
                    return;
                }
                _slRows = rows.map(r => ({ id: r.id, live: !r.logoutAt && liveIds.has(r.id) }));
                _slSelected.clear();
                const built = rows.map(r => {
                    const cb = `<input type="checkbox" class="sl-cb" data-id="${r.id}" onchange="_slToggle('${r.id}', this.checked)" aria-label="تحديد">`;
                    const who = r.guest
                        ? (r.name ? `<span style="direction:rtl;unicode-bidi:plaintext">زائر: ${escapeHtml(r.name)}</span>` : 'زائر')
                        : escapeHtml(r.email || '—');
                    let to, dur, isLive = false;
                    if (r.logoutAt) {
                        const sameDay = _fmtLogDate(r.logoutAt) === _fmtLogDate(r.loginAt);
                        to = sameDay ? _fmtLogTime(r.logoutAt) : `${_fmtLogDate(r.logoutAt)} ${_fmtLogTime(r.logoutAt)}`;
                        dur = _fmtLogDuration(r.loginAt, r.logoutAt);
                    } else if (liveIds.has(r.id)) {
                        to = '<span class="text-emerald-600 font-black">متصل الآن</span>'; dur = '—'; isLive = true;
                    } else { to = '—'; dur = '—'; }
                    const tr = `<tr class="hover:bg-slate-50">
                        <td class="font-bold text-slate-800" style="direction:ltr">${who}</td>
                        <td class="text-sm text-slate-600">${escapeHtml(_sessDeviceText(r)) || '—'}</td>
                        <td class="text-sm text-slate-600">${_fmtLogDate(r.loginAt)}</td>
                        <td class="text-sm text-slate-600">${_fmtLogTime(r.loginAt)}</td>
                        <td class="text-sm text-slate-600">${to}</td>
                        <td class="text-sm text-slate-500">${dur}</td>
                        <td>${cb}</td>
                    </tr>`;
                    // نفس البيانات على شكل كارت منفصل (بيظهر على الموبايل بدل الجدول)
                    const card = `<div class="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                        <div class="flex items-start justify-between gap-2">
                            <label class="shrink-0 pt-0.5">${cb}</label>
                            <div class="font-black text-slate-800 text-sm break-all flex-1" style="direction:ltr;text-align:right">${who}</div>
                            ${isLive ? '<span class="shrink-0 text-[10px] font-black text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-full px-2 py-0.5">متصل الآن</span>' : ''}
                        </div>
                        <div class="grid grid-cols-2 gap-x-3 gap-y-3 mt-3 text-xs">
                            <div><span class="block text-slate-400 font-bold mb-0.5">التاريخ</span><span class="text-slate-700 font-bold">${_fmtLogDate(r.loginAt)}</span></div>
                            <div><span class="block text-slate-400 font-bold mb-0.5">المدة</span><span class="text-slate-700 font-bold">${dur}</span></div>
                            <div><span class="block text-slate-400 font-bold mb-0.5">من</span><span class="text-slate-700 font-bold">${_fmtLogTime(r.loginAt)}</span></div>
                            <div><span class="block text-slate-400 font-bold mb-0.5">إلى</span><span class="text-slate-700 font-bold">${to}</span></div>
                            <div><span class="block text-slate-400 font-bold mb-0.5">الجهاز</span><span class="text-slate-700 font-bold" style="overflow-wrap:anywhere">${escapeHtml(_sessDeviceText(r)) || '—'}</span></div>
                        </div>
                    </div>`;
                    return { tr: tr, card: card };
                });
                body.innerHTML = built.map(x => x.tr).join('');
                if (cards) cards.innerHTML = built.map(x => x.card).join('');
                _slUpdateBar();
            } catch (err) {
                body.innerHTML = '<tr><td colspan="7" class="text-center text-red-500 py-4">تعذر تحميل السجل: ' + escapeHtml(err.code || err.message) + '</td></tr>';
                if (cards) cards.innerHTML = '<div class="text-center text-red-500 py-4 text-sm">تعذر تحميل السجل: ' + escapeHtml(err.code || err.message) + '</div>';
            }
        }

        // ─── الشات بين موظفين (1 لـ 1) ─────────────────────────────────
        // chats/<cid>/<msgId> = {from, text, ts} — cid = مفتاحا الإيميلين مرتّبين ومفصولين بـ ~
        // userChats/<me>/<peer> = آخر رسالة (لقائمة المحادثات والتنبيه)، chatRead/<me>/<peer> = آخر وقت قراءة
        // (var بدل let عشان renderHeader يقدر يقرأ العدّاد في أي وقت من غير مشاكل ترتيب التحميل)
        var _chatMe = null;
        var _chatSummaries = {};
        var _chatReadAt = {};
        var _chatDirectory = [];
        var _chatInitDone = false;
        var _chatPeer = null;
        var _chatQuery = null;
        var _chatAddedHandler = null;
        var _chatLastRenderedDay = '';
        var _chatReadTimer = null;

        function _chatId(a, b) { const x = emailKey(a), y = emailKey(b); return x < y ? x + '~' + y : y + '~' + x; }
        function _chatKeyToEmail(k) { return String(k || '').replace(/,/g, '.'); }
        function _chatModalOpen() { const m = document.getElementById('chatModal'); return !!m && !m.classList.contains('hidden'); }

        function _chatOnlineEmails() {
            const set = new Set();
            _onlineSessions.forEach(x => { if (!x.guest && x.email) set.add(String(x.email).toLowerCase()); });
            return set;
        }

        function _chatIsUnread(peerKey) {
            const x = _chatSummaries[peerKey];
            if (!x || x.from === _chatMe) return false;
            if (_chatPeer && emailKey(_chatPeer) === peerKey && _chatModalOpen()) return false;
            return (x.ts || 0) > (_chatReadAt[peerKey] || 0);
        }
        function getChatUnreadCount() { return Object.keys(_chatSummaries || {}).filter(_chatIsUnread).length; }
        function updateChatBadge() {
            const b = document.getElementById('chatCountBadge');
            if (!b) return;
            const n = getChatUnreadCount();
            b.textContent = n;
            b.classList.toggle('hidden', n === 0);
        }

        function startChat() {
            if (!CLOUD_ENABLED || !state.isLoggedIn || isGuest()) return;
            stopChat();
            _chatMe = emailKey(state.currentUserEmail);
            _chatInitDone = false;
            db.ref('userChats/' + _chatMe).on('value', (snap) => {
                const next = snap.val() || {};
                if (_chatInitDone) {
                    Object.keys(next).forEach(k => {
                        const n = next[k], o = _chatSummaries[k];
                        const viewing = _chatPeer && emailKey(_chatPeer) === k && _chatModalOpen() && document.visibilityState === 'visible';
                        if (n && n.from !== _chatMe && (!o || (n.ts || 0) > (o.ts || 0)) && !viewing) {
                            showToast('💬 رسالة جديدة من ' + _chatKeyToEmail(k), 'success');
                        }
                    });
                }
                _chatSummaries = next;
                _chatInitDone = true;
                updateChatBadge();
                renderChatList();
            }, err => console.warn('userChats listener failed:', err && err.code));
            db.ref('chatRead/' + _chatMe).on('value', (snap) => {
                _chatReadAt = snap.val() || {};
                updateChatBadge();
                renderChatList();
            }, err => console.warn('chatRead listener failed:', err && err.code));
            loadChatDirectory();
        }

        function stopChat() {
            if (_chatMe) {
                db.ref('userChats/' + _chatMe).off('value');
                db.ref('chatRead/' + _chatMe).off('value');
            }
            _detachChatConversation();
            clearTimeout(_chatReadTimer);
            _chatMe = null; _chatSummaries = {}; _chatReadAt = {}; _chatPeer = null; _chatInitDone = false;
        }

        function _detachChatConversation() {
            if (_chatQuery && _chatAddedHandler) _chatQuery.off('child_added', _chatAddedHandler);
            _chatQuery = null; _chatAddedHandler = null;
        }

        // قائمة الزملاء: كل المستخدمين المفعّلين + الأدمن (لو القواعد ما سمحتش بقراءتها، بنكتفي بالمتصلين والمحادثات الموجودة)
        async function loadChatDirectory() {
            const emails = new Set([ADMIN_EMAIL]);
            try {
                const snap = await db.ref('allowedUsers').once('value');
                const val = snap.val() || {};
                Object.keys(val).forEach(k => emails.add(String((val[k] && val[k].email) || _chatKeyToEmail(k)).toLowerCase()));
            } catch (err) { console.warn('chat directory failed:', err && err.code); }
            emails.delete(String(state.currentUserEmail || '').toLowerCase());
            _chatDirectory = Array.from(emails);
            renderChatList();
        }

        function _updateChatSubtitle() {
            const el = document.getElementById('chatSubtitle');
            if (!el) return;
            const online = _chatOnlineEmails();
            if (_chatPeer) { el.textContent = online.has(_chatPeer) ? '🟢 متصل الآن' : 'غير متصل'; return; }
            const me = String(state.currentUserEmail || '').toLowerCase();
            let n = 0;
            online.forEach(e => { if (e !== me) n++; });
            el.textContent = n ? n + ' زميل متصل الآن' : 'لا يوجد زملاء متصلون الآن';
        }

        function renderChatList() {
            if (!_chatModalOpen()) return;
            if (_gcOpen) return;   // الشات العام مفتوح: ما نلمسش العنوان
            _updateChatSubtitle();
            if (_chatPeer) return;
            const pane = document.getElementById('chatListPane');
            if (!pane) return;
            const me = String(state.currentUserEmail || '').toLowerCase();
            const online = _chatOnlineEmails();
            const all = new Set(_chatDirectory);
            online.forEach(e => all.add(e));
            Object.keys(_chatSummaries).forEach(k => all.add(_chatKeyToEmail(k)));
            all.delete(me);
            const rows = Array.from(all).map(email => {
                const k = emailKey(email);
                return { email: email, s: _chatSummaries[k] || null, online: online.has(email), unread: _chatIsUnread(k) };
            });
            const rank = r => r.unread ? 0 : r.online ? 1 : r.s ? 2 : 3;
            rows.sort((a, b) => rank(a) - rank(b) || ((b.s && b.s.ts) || 0) - ((a.s && a.s.ts) || 0) || a.email.localeCompare(b.email));
            if (!rows.length) {
                pane.innerHTML = '<div class="p-8 text-center text-sm text-slate-400">لا يوجد زملاء لبدء محادثة معهم</div>';
                return;
            }
            const today = _fmtLogDate(Date.now());
            pane.innerHTML = rows.map(r => {
                const preview = r.s && r.s.text ? (r.s.from === _chatMe ? 'أنت: ' : '') + r.s.text : (r.online ? 'متصل الآن' : '');
                const when = r.s && r.s.ts ? (_fmtLogDate(r.s.ts) === today ? _fmtLogTime(r.s.ts) : _fmtLogDate(r.s.ts)) : '';
                return `<button type="button" data-email="${escapeHtml(r.email)}" onclick="openChatWith(this.dataset.email)" class="w-full flex items-center gap-3 px-4 py-3 text-right border-b border-slate-100 hover:bg-white transition-colors">
                    <span class="relative shrink-0">
                        <span class="w-10 h-10 rounded-full bg-[#6E1418]/10 text-[#6E1418] flex items-center justify-center font-black uppercase">${escapeHtml(r.email.charAt(0))}</span>
                        ${r.online ? '<span class="absolute -bottom-0.5 -left-0.5 w-3 h-3 rounded-full bg-emerald-500 border-2 border-white"></span>' : ''}
                    </span>
                    <span class="flex-1 min-w-0">
                        <span class="block font-bold text-sm text-slate-800 truncate" style="direction:ltr;text-align:right">${escapeHtml(r.email)}</span>
                        <span class="block text-xs ${r.unread ? 'text-slate-800 font-bold' : 'text-slate-500'} truncate">${escapeHtml(preview)}</span>
                    </span>
                    <span class="flex flex-col items-end gap-1 shrink-0">
                        <span class="text-[10px] text-slate-400">${escapeHtml(when)}</span>
                        ${r.unread ? '<span class="w-2.5 h-2.5 rounded-full" style="background:#6E1418"></span>' : ''}
                    </span>
                </button>`;
            }).join('');
        }

        function toggleChatModal() {
            if (isGuest()) return;
            const modal = document.getElementById('chatModal');
            if (!modal) return;
            if (!_chatMe) { showToast('الشات غير متاح الآن — تأكد من الاتصال بالإنترنت', 'error'); return; }
            if (modal.classList.contains('hidden')) {
                _gcOpen = false; _gcDetachConv();
                modal.classList.remove('hidden');
                closeChatConversation();
                if (typeof lucide !== 'undefined') refreshIcons('chatModal');
            } else {
                modal.classList.add('hidden');
                _detachChatConversation();
                _chatPeer = null;
                clearTimeout(_chatReadTimer);
                updateChatBadge();
            }
        }

        function closeChatConversation() {
            _detachChatConversation();
            _chatPeer = null;
            clearTimeout(_chatReadTimer);
            const lp = document.getElementById('chatListPane'), cp = document.getElementById('chatConvPane'), bb = document.getElementById('chatBackBtn'), t = document.getElementById('chatTitle');
            if (lp) lp.classList.remove('hidden');
            if (cp) cp.classList.add('hidden');
            if (bb) bb.classList.add('hidden');
            if (t) { t.textContent = 'المحادثات'; t.style.direction = ''; }
            updateChatBadge();
            renderChatList();
        }

        function openChatWith(email) {
            if (!_chatMe) return;
            _chatPeer = String(email).toLowerCase();
            _detachChatConversation();
            _chatLastRenderedDay = '';
            const lp = document.getElementById('chatListPane'), cp = document.getElementById('chatConvPane'), bb = document.getElementById('chatBackBtn'), t = document.getElementById('chatTitle');
            if (lp) lp.classList.add('hidden');
            if (cp) cp.classList.remove('hidden');
            if (bb) bb.classList.remove('hidden');
            if (t) { t.textContent = _chatPeer; t.style.direction = 'ltr'; }
            _updateChatSubtitle();
            const box = document.getElementById('chatMessages');
            if (box) box.innerHTML = '';
            const cid = _chatId(state.currentUserEmail, _chatPeer);
            _chatQuery = db.ref('chats/' + cid).orderByKey().limitToLast(100);
            _chatAddedHandler = (snap) => {
                const m = snap.val();
                if (!m) return;
                _appendChatMessage(m);
                if (m.from !== _chatMe) _markChatRead();
            };
            _chatQuery.on('child_added', _chatAddedHandler, (err) => {
                console.warn('chat listener failed:', err && err.code);
                showToast('تعذّر تحميل المحادثة', 'error');
            });
            _markChatRead();
            updateChatBadge();
            const inp = document.getElementById('chatInput');
            if (inp && !window.matchMedia('(pointer: coarse)').matches) setTimeout(() => inp.focus(), 50);
        }

        function _appendChatMessage(m) {
            const box = document.getElementById('chatMessages');
            if (!box) return;
            const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
            const ts = typeof m.ts === 'number' ? m.ts : Date.now();
            const day = _fmtLogDate(ts);
            if (day !== _chatLastRenderedDay) {
                _chatLastRenderedDay = day;
                const sep = document.createElement('div');
                sep.className = 'text-center text-[11px] text-slate-400 py-1';
                sep.textContent = day;
                box.appendChild(sep);
            }
            const mine = m.from === _chatMe;
            const row = document.createElement('div');
            row.className = 'flex ' + (mine ? 'justify-start' : 'justify-end');
            const bubble = document.createElement('div');
            bubble.className = 'max-w-[80%] rounded-2xl px-3 py-2 text-sm shadow-sm ' + (mine ? 'text-white' : 'bg-slate-100 text-slate-800');
            if (mine) bubble.style.backgroundColor = '#6E1418';
            const txt = document.createElement('div');
            txt.style.whiteSpace = 'pre-wrap';
            txt.style.wordBreak = 'break-word';
            txt.textContent = String(m.text || '');
            const time = document.createElement('div');
            time.className = 'text-[10px] mt-1 ' + (mine ? 'text-white/70' : 'text-slate-400');
            time.textContent = _fmtLogTime(ts);
            bubble.appendChild(txt);
            bubble.appendChild(time);
            row.appendChild(bubble);
            box.appendChild(row);
            if (mine || nearBottom) box.scrollTop = box.scrollHeight;
        }

        function _markChatRead() {
            if (!_chatMe || !_chatPeer) return;
            clearTimeout(_chatReadTimer);
            _chatReadTimer = setTimeout(() => {
                if (!_chatMe || !_chatPeer || !_chatModalOpen()) return;
                db.ref('chatRead/' + _chatMe + '/' + emailKey(_chatPeer)).set(firebase.database.ServerValue.TIMESTAMP).catch(() => {});
            }, 400);
        }

        async function sendChatMessage() {
            if (_gcOpen) return sendGroupMessage();   // الشات العام
            if (!_chatMe || !_chatPeer) return;
            const input = document.getElementById('chatInput');
            if (!input) return;
            const text = input.value.trim().slice(0, 500);
            if (!text) return;
            const me = _chatMe, peer = emailKey(_chatPeer);
            const cid = _chatId(state.currentUserEmail, _chatPeer);
            const mid = db.ref('chats/' + cid).push().key;
            const TS = firebase.database.ServerValue.TIMESTAMP;
            const meta = { from: me, text: text.slice(0, 80), ts: TS };
            const updates = {};
            updates['chats/' + cid + '/' + mid] = { from: me, text: text, ts: TS };
            updates['userChats/' + me + '/' + peer] = meta;
            updates['userChats/' + peer + '/' + me] = meta;
            input.value = '';
            try {
                await db.ref().update(updates);
            } catch (err) {
                console.warn('chat send failed:', err && err.code);
                input.value = text;
                showToast('تعذّر إرسال الرسالة', 'error');
            }
        }

        // ─── الشات العام (كل المستخدمين + الزائرين) ───────────────────────
        // groupChat/<msgId> = {from, text, ts[, name للزائر]} — from = مفتاح الإيميل أو g_<uid> للزائر
        // الكل بيمسح رسالته هو بس، والأدمن بيمسح أي رسالة (القواعد بتفرض ده من السيرفر)
        // إشعارات الموبايل: Cloud Function منفصلة (notifyGroupChat) — مفيهاش أي كود تاني من الإشعارات الحالية
        var _gcOpen = false, _gcConvQuery = null, _gcAddH = null, _gcRemH = null, _gcLastDay = '';
        var _gcWatchQ = null, _gcWatchH = null, _gcInit = false, _gcMsgs = [], _gcLastKey = '';
        var _gcSeenTs = 0, _gcReadTimer = null, _gcRetryT = null, _gcRetries = 0;

        function _gcIdentity() {
            if (!state.isLoggedIn) return null;
            if (isGuest()) {
                const u = auth.currentUser;
                if (!u) return null;
                return { key: 'g_' + u.uid, name: String(getGuestName() || 'زائر').slice(0, 30), guest: true };
            }
            if (!state.currentUserEmail) return null;
            return { key: emailKey(state.currentUserEmail), name: '', guest: false };
        }
        function _gcReadStoreKey(k) { return 'gc_read_ts:' + k; }
        function _gcReadTs(k) { try { return Number(localStorage.getItem(_gcReadStoreKey(k))) || 0; } catch (e) { return 0; } }
        function _gcDisplayName(m) {
            const f = String((m && m.from) || '');
            if (f.indexOf('g_') === 0) return (m && m.name ? String(m.name).slice(0, 30) : 'زائر') + ' (زائر)';
            const local = _chatKeyToEmail(f).split('@')[0] || '';
            const first = local.split(/[._\-+0-9]+/)[0] || local;
            return first ? first.charAt(0).toUpperCase() + first.slice(1) : 'مستخدم';
        }
        function _gcViewing() { return _gcOpen && _chatModalOpen() && document.visibilityState === 'visible'; }
        function _gcUnreadCount() {
            const id = _gcIdentity();
            if (!id || _gcViewing()) return 0;
            const rt = _gcReadTs(id.key);
            return _gcMsgs.filter(m => m.from !== id.key && (m.ts || 0) > rt).length;
        }
        function updateGcBadge() {
            const b = document.getElementById('gcBadge');
            if (!b) return;
            const n = _gcUnreadCount();
            b.textContent = n > 9 ? '9+' : String(n);
            b.classList.toggle('hidden', n === 0);
        }
        function _gcMarkRead(ts) {
            if (ts && ts > _gcSeenTs) _gcSeenTs = ts;
            clearTimeout(_gcReadTimer);
            _gcReadTimer = setTimeout(() => {
                const id = _gcIdentity();
                if (!id || !_gcViewing() || !_gcSeenTs) return;
                try { localStorage.setItem(_gcReadStoreKey(id.key), String(_gcSeenTs)); } catch (e) {}
                updateGcBadge();
            }, 300);
        }

        function startGroupChat() {
            stopGroupChat();
            if (!CLOUD_ENABLED || !state.isLoggedIn) return;
            const id = _gcIdentity();
            if (!id) {
                // الزائر: جلسة Firebase ممكن تتأخر لحظات بعد فتح التطبيق
                if (isGuest() && _gcRetries++ < 8) _gcRetryT = setTimeout(startGroupChat, 1500);
                return;
            }
            _gcRetries = 0; _gcWatchPin(); _gcInit = false; _gcMsgs = []; _gcLastKey = '';
            _gcWatchQ = db.ref('groupChat').orderByKey().limitToLast(50);
            _gcWatchH = (snap) => {
                const arr = [];
                snap.forEach(c => { const v = c.val(); if (v) arr.push(Object.assign({ _k: c.key }, v)); });
                const prevLast = _gcLastKey;
                _gcMsgs = arr;
                const last = arr[arr.length - 1];
                _gcLastKey = last ? last._k : '';
                if (_gcInit && last && last._k !== prevLast && last.from !== id.key && !_gcViewing()) {
                    const label = _gcMentionsMe(last, id) ? '🔔 أشار إليك ' : '💬 ';
                    showToast(label + _gcDisplayName(last) + ': ' + _gcBody(last.text).slice(0, 60), 'success');
                }
                const firstLoad = !_gcInit;
                _gcInit = true;
                if (last && _gcViewing()) _gcMarkRead(last.ts || 0);
                updateGcBadge();
                if (firstLoad) _gcAutoOpen();
            };
            _gcWatchQ.on('value', _gcWatchH, err => console.warn('groupChat watch failed:', err && err.code));
        }

        function stopGroupChat() {
            clearTimeout(_gcRetryT);
            if (_gcWatchQ && _gcWatchH) _gcWatchQ.off('value', _gcWatchH);
            _gcWatchQ = null; _gcWatchH = null;
            _gcDetachConv();
            _gcUnwatchPin();
            _gcOpen = false; _gcMsgs = []; _gcLastKey = ''; _gcInit = false;
            clearTimeout(_gcReadTimer);
            updateGcBadge();
        }

        function _gcDetachConv() {
            if (_gcConvQuery) {
                if (_gcAddH) _gcConvQuery.off('child_added', _gcAddH);
                if (_gcRemH) _gcConvQuery.off('child_removed', _gcRemH);
            }
            _gcConvQuery = null; _gcAddH = null; _gcRemH = null;
        }

        function openGroupChat() {
            const id = _gcIdentity();
            const modal = document.getElementById('chatModal');
            if (!id || !modal) { showToast('الشات غير متاح الآن — تأكد من الاتصال بالإنترنت', 'error'); return; }
            _detachChatConversation(); _chatPeer = null; clearTimeout(_chatReadTimer);
            _gcDetachConv();
            _gcOpen = true; _gcLastDay = '';
            // أول رسالة غير مقروءة (بنحددها قبل ما الفتح يعلّم الرسائل كمقروءة)
            const readTs = _gcReadTs(id.key);
            const firstUnread = readTs ? _gcMsgs.find(m => m.from !== id.key && (m.ts || 0) > readTs) : null;
            _gcDividerKey = firstUnread ? firstUnread._k : '';
            _gcSetReply(null);
            modal.classList.remove('hidden');
            const lp = document.getElementById('chatListPane'), cp = document.getElementById('chatConvPane'),
                  bb = document.getElementById('chatBackBtn'), t = document.getElementById('chatTitle'),
                  st = document.getElementById('chatSubtitle'), box = document.getElementById('chatMessages');
            if (lp) lp.classList.add('hidden');
            if (cp) cp.classList.remove('hidden');
            if (bb) bb.classList.add('hidden');
            if (t) { t.textContent = 'الشات العام'; t.style.direction = ''; }
            if (st) st.textContent = 'مفتوح لكل المستخدمين والزائرين';
            if (box) box.innerHTML = '';
            _gcConvQuery = db.ref('groupChat').orderByKey().limitToLast(100);
            _gcAddH = (snap) => {
                const m = snap.val();
                if (!m) return;
                _gcAppend(snap.key, m, id);
                _gcMarkRead(m.ts || 0);
            };
            _gcRemH = (snap) => {
                const b = document.getElementById('chatMessages');
                const el = b && b.querySelector('[data-mid="' + snap.key + '"]');
                if (el) el.remove();
            };
            _gcConvQuery.on('child_added', _gcAddH, (err) => {
                // تشخيص: بنعرض كود الخطأ وهوية جلسة Firebase الفعلية عشان نعرف السبب بالظبط (قواعد؟ جلسة؟ قاعدة بيانات تانية؟)
                const code = (err && err.code) ? String(err.code) : 'unknown';
                const u = auth.currentUser;
                const who = u ? ((u.email || '—') + ' / ' + (u.isAnonymous ? 'anonymous' : ((u.providerData && u.providerData[0] && u.providerData[0].providerId) || 'unknown'))) : 'لا توجد جلسة Firebase';
                console.warn('groupChat listener failed:', code, err && err.message, '| user:', who, '| db:', firebase.app().options.databaseURL);
                showToast('تعذّر تحميل الشات العام [' + code + ' | ' + who + ']', 'error');
            });
            _gcConvQuery.on('child_removed', _gcRemH);
            _gcConvQuery.once('value', () => {
                const d = document.getElementById('gcNewDivider');
                if (d) d.scrollIntoView({ block: 'start' });
            }, () => {});
            _gcRenderPin();
            if (typeof lucide !== 'undefined') refreshIcons('chatModal');
            updateGcBadge();
            const inp = document.getElementById('chatInput');
            if (inp && !window.matchMedia('(pointer: coarse)').matches) setTimeout(() => inp.focus(), 50);
        }

        // قفل نافذة الشات (عام أو خاص)
        function closeChatModal() {
            const modal = document.getElementById('chatModal');
            if (!modal) return;
            if (_gcOpen) {
                _gcDetachConv();
                _gcOpen = false;
                modal.classList.add('hidden');
                updateGcBadge();
                return;
            }
            toggleChatModal();
        }

        function _gcAppend(key, m, id) {
            const box = document.getElementById('chatMessages');
            if (!box || box.querySelector('[data-mid="' + key + '"]')) return;
            const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
            const ts = typeof m.ts === 'number' ? m.ts : Date.now();
            const day = _fmtLogDate(ts);
            if (day !== _gcLastDay) {
                _gcLastDay = day;
                const sep = document.createElement('div');
                sep.className = 'text-center text-[11px] text-slate-400 py-1';
                sep.textContent = day;
                box.appendChild(sep);
            }
            const mine = m.from === id.key;
            if (key === _gcDividerKey) {
                const div = document.createElement('div');
                div.id = 'gcNewDivider';
                div.className = 'text-center text-[11px] font-black py-1 border-t border-red-300 text-red-600';
                div.textContent = 'رسائل جديدة';
                box.appendChild(div);
            }
            const row = document.createElement('div');
            row.className = 'flex ' + (mine ? 'justify-start' : 'justify-end');
            row.dataset.mid = key;
            const bubble = document.createElement('div');
            bubble.className = 'max-w-[80%] rounded-2xl px-3 py-2 text-sm shadow-sm ' + (mine ? 'text-white' : 'bg-slate-100 text-slate-800');
            if (mine) bubble.style.backgroundColor = '#6E1418';
            if (!mine) {
                const nm = document.createElement('div');
                nm.className = 'text-[11px] font-black mb-0.5';
                nm.style.color = '#6E1418';
                nm.textContent = _gcDisplayName(m);
                bubble.appendChild(nm);
            }
            const txt = document.createElement('div');
            txt.style.whiteSpace = 'pre-wrap';
            txt.style.wordBreak = 'break-word';
            _gcFillText(txt, String(m.text || ''), id, mine);
            if (!mine && _gcMentionsMe(m, id)) bubble.style.boxShadow = '0 0 0 2px #A88A45';
            const foot = document.createElement('div');
            foot.className = 'flex items-center justify-between gap-3 mt-1';
            const time = document.createElement('span');
            time.className = 'text-[10px] ' + (mine ? 'text-white/70' : 'text-slate-400');
            time.textContent = _fmtLogTime(ts);
            foot.appendChild(time);
            const rep = _gcFootButton('↩ رد', 'رد على الرسالة', () => _gcSetReply(m));
            foot.appendChild(rep);
            if (state.currentUserEmail === ADMIN_EMAIL) foot.appendChild(_gcFootButton('📌', 'تثبيت الرسالة', () => _gcPin(key, m)));
            if (mine || state.currentUserEmail === ADMIN_EMAIL) {
                const del = document.createElement('button');
                del.type = 'button';
                del.className = 'text-[11px] font-bold opacity-80 hover:opacity-100';
                del.textContent = '🗑';
                del.title = 'حذف الرسالة';
                del.onclick = () => {
                    if (del.dataset.armed !== '1') {
                        del.dataset.armed = '1';
                        del.textContent = 'تأكيد الحذف؟';
                        setTimeout(() => { if (del.isConnected) { del.dataset.armed = ''; del.textContent = '🗑'; } }, 3000);
                        return;
                    }
                    if (_gcPinned && _gcPinned.id === key && state.currentUserEmail === ADMIN_EMAIL) db.ref('groupChatPin').remove().catch(() => {});
                    db.ref('groupChat/' + key).remove().catch(() => showToast('تعذّر حذف الرسالة', 'error'));
                };
                foot.appendChild(del);
            }
            bubble.appendChild(txt);
            bubble.appendChild(foot);
            row.appendChild(bubble);
            box.appendChild(row);
            if (mine || nearBottom) box.scrollTop = box.scrollHeight;
        }

        async function sendGroupMessage() {
            const id = _gcIdentity();
            if (!id) return;
            const input = document.getElementById('chatInput');
            if (!input) return;
            const typed = input.value.trim();
            if (!typed) return;
            // الرد بيتحفظ سطر أول جوه نص الرسالة، فمش محتاج تغيير في قواعد قاعدة البيانات
            const reply = _gcReply;
            const text = reply ? '↩ ' + reply.name + ': ' + reply.snippet + '\n' + typed : typed;
            if (text.length > 500) { showToast('الرسالة طويلة على الرد، قصّرها شوية', 'error'); return; }
            const msg = { from: id.key, text: text, ts: firebase.database.ServerValue.TIMESTAMP };
            if (id.guest) msg.name = id.name;
            input.value = '';
            _gcSetReply(null);
            try {
                await db.ref('groupChat').push().set(msg);
            } catch (err) {
                console.warn('group chat send failed:', err && err.code);
                input.value = typed;
                _gcSetReply(reply);
                showToast('تعذّر إرسال الرسالة', 'error');
            }
        }

        // سجل الدخول بيتفتح في شاشة منبثقة مستقلة (زر الرجوع في أندرويد بيقفلها تلقائيًا)
        function openSessionLogsModal() {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            const m = document.getElementById('sessionLogsModal');
            if (!m) return;
            m.classList.remove('hidden');
            refreshIcons('sessionLogsModal');
            loadSessionLogs();
        }

        let _onlineWatchRetries = 0;
        function startOnlineWatch() {
            if (!state.isLoggedIn || isGuest()) return;
            db.ref('presence').off('value');
            db.ref('presence').on('value', (snap) => {
                _onlineWatchRetries = 0;
                const val = snap.val() || {};
                _onlineSessions = Object.keys(val).filter(k => val[k]).map(k => Object.assign({ _k: k }, val[k]));
                renderOnlineNow();
            }, (err) => {
                console.warn('presence listener cancelled:', err && err.code);
                // لو المستمع اتلغى (انتهاء توكن / تغيير قواعد / انقطاع) نعيد تشغيله بدل ما يفضل العداد على 0
                if (_onlineWatchRetries < 5) {
                    _onlineWatchRetries++;
                    setTimeout(startOnlineWatch, 3000 * _onlineWatchRetries);
                }
            });
        }

        // الموظف يتعدّ مرة واحدة حتى لو فاتح من أكتر من جهاز، والزوار يتعدّوا بعدد جلساتهم
        // الجلسة الخاملة (lastActive أقدم من PRESENCE_IDLE_MS) بتظهر منفصلة ومش بتدخل في العدد
        function _isIdleSession(s) {
            if (!s) return false;
            // جلسة نسخة قديمة (تاب مفتوح من قبل التحديث) مفيهاش lastActive: نقيس من وقت الدخول
            const ts = s.lastActive || s.since;
            if (!ts) return false;
            return (Date.now() + _serverOffset - ts) > PRESENCE_IDLE_MS;
        }

        // جلسة خاملة أكتر من 12 ساعة = سجل عالق (التطبيق اتقفل بشكل غير سليم) فنخفيها من القايمة والعدادات
        const PRESENCE_STALE_MS = 12 * 60 * 60 * 1000;
        function _isStaleSession(s) {
            if (!s) return false;
            const ts = s.lastActive || s.since;
            if (!ts) return false;
            return (Date.now() + _serverOffset - ts) > PRESENCE_STALE_MS;
        }

        // للأدمن: مسح الجلسات الخاملة (أكتر من ساعة بدون نشاط) من قاعدة البيانات
        async function clearIdlePresence() {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            const ONE_H = 60 * 60 * 1000;
            const old = _onlineSessions.filter(s => {
                const ts = s.lastActive || s.since;
                return s._k && ts && (Date.now() + _serverOffset - ts) > ONE_H;
            });
            if (!old.length) { showToast('مفيش جلسات خاملة لمسحها', 'success'); return; }
            if (!confirm('مسح ' + old.length + ' جلسة خاملة (أكتر من ساعة بدون نشاط) من قايمة المتصلين؟\nلو أي منها شغالة فعلًا هترجع تظهر أول ما صاحبها يفتح التطبيق أو يدخله من جديد.')) return;
            let ok = 0, fail = 0, denied = false;
            for (const s of old) {
                try { await db.ref('presence/' + s._k).remove(); ok++; }
                catch (err) { fail++; if (err && err.code === 'PERMISSION_DENIED') denied = true; }
            }
            if (fail) showToast('اتمسح ' + ok + ' وفشل ' + fail + (denied ? ' — حدّث قواعد Firebase أولًا' : ''), 'error');
            else showToast('تم مسح ' + ok + ' جلسة خاملة', 'success');
        }

        function getOnlineSummary() {
            const active = new Set(), anyUser = new Set();
            let guests = 0, idleGuests = 0;
            const guestNames = [], guestNameDev = {};
            const devActive = {}, devIdle = {}; // الإيميل -> أجهزة الجلسات (النشطة / الخاملة)
            _onlineSessions.forEach(s => {
                if (_isStaleSession(s)) return;
                const idle = _isIdleSession(s);
                if (s.guest) {
                    if (idle) idleGuests++;
                    else { guests++; if (s.name) { guestNames.push(String(s.name)); if (s.device) guestNameDev[String(s.name)] = _sessDeviceText(s); } }
                } else if (s.email) {
                    const k = String(s.email).toLowerCase();
                    anyUser.add(k);
                    if (!idle) active.add(k);
                    if (s.device) { const m = idle ? devIdle : devActive; (m[k] = m[k] || new Set()).add(_sessDeviceText(s)); }
                }
            });
            const idleUsers = Array.from(anyUser).filter(k => !active.has(k)).sort();
            return { users: Array.from(active).sort(), idleUsers: idleUsers, guests: guests, guestNames: guestNames, guestNameDev: guestNameDev, devActive: devActive, devIdle: devIdle, idleGuests: idleGuests, total: active.size + guests };
        }

        function renderOnlineNow(skipChat) {
            const sum = getOnlineSummary();
            const badge = document.getElementById('onlineCountBadge');
            if (badge) badge.textContent = sum.total;
            const cnt = document.getElementById('onlineNowCount');
            const idleN = sum.idleUsers.length + sum.idleGuests;
            if (cnt) cnt.textContent = `${sum.total} متصل — ${sum.users.length} موظف · ${sum.guests} زائر` + (idleN ? ` · ${idleN} خامل` : '');
            const box = document.getElementById('onlineNowList');
            if (box) {
                const chip = 'inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 max-w-full bg-white border border-emerald-200 text-emerald-900 text-sm font-bold rounded-2xl px-3 py-1';
                const dot = '<span class="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>';
                const idleDot = '<span class="w-2 h-2 rounded-full shrink-0" style="background:#94a3b8"></span>';
                const devTag = (set) => {
                    const t = set ? Array.from(set).filter(Boolean).map(escapeHtml).join(' + ') : '';
                    return t ? ` <span class="text-[11px] font-bold text-slate-500" style="direction:rtl;unicode-bidi:isolate;white-space:normal;overflow-wrap:anywhere;min-width:0">${t}</span>` : '';
                };
                box.innerHTML = sum.users.map(e =>
                    `<span class="${chip}" style="direction:ltr">${dot}<span style="overflow-wrap:anywhere;min-width:0">${escapeHtml(e)}</span>${e === ADMIN_EMAIL ? ' <span class="text-emerald-600 font-black">(أنت)</span>' : ''}${devTag(sum.devActive[e])}</span>`
                ).join('')
                + sum.guestNames.map(n => `<span class="${chip}">${dot}زائر: ${escapeHtml(n)}${devTag(sum.guestNameDev[n] ? [sum.guestNameDev[n]] : null)}</span>`).join('')
                + ((sum.guests - sum.guestNames.length) > 0 ? `<span class="${chip}">${dot}زائر × ${sum.guests - sum.guestNames.length}</span>` : '')
                + sum.idleUsers.map(e => `<span class="${chip}" style="direction:ltr;opacity:.55">${idleDot}${escapeHtml(e)} <span class="font-black">(خامل)</span>${devTag(sum.devIdle[e])}</span>`).join('')
                + (sum.idleGuests ? `<span class="${chip}" style="opacity:.55">${idleDot}زائر خامل × ${sum.idleGuests}</span>` : '');
            }
            if (!skipChat) renderChatList();
        }

        // إعادة حساب "خامل" كل 30 ثانية (بدون إعادة رسم الشات)
        setInterval(function () { if (_onlineSessions.length) renderOnlineNow(true); }, 30000);

        function saveLocal() {
            // ارفع العداد أولاً — يُبطل أي دورة مزامنة جارية كانت بدأت قبل هذه العملية
            state._opsVersion++;
            localStorage.setItem('hotel_bookings_local', JSON.stringify(state.bookings));
            localStorage.setItem('hotel_logs_local', JSON.stringify(state.activityLogs));
            localStorage.setItem('hotel_deleted_ids', JSON.stringify(state.pendingDeletions));
            syncToCloud();
        }

        function saveLocalStateOnly() {
            localStorage.setItem('hotel_bookings_local', JSON.stringify(state.bookings));
            localStorage.setItem('hotel_logs_local', JSON.stringify(state.activityLogs));
            localStorage.setItem('hotel_notifications', JSON.stringify(state.notifications));
        }

        // --- Notification System ---
        function addNotification(text, type, bookingDate) {
            const notif = {
                id: Date.now() + Math.random(),
                text: text,
                type: type, // 'add' or 'delete'
                time: new Date().toLocaleTimeString('ar-EG'),
                date: new Date().toLocaleDateString('ar-EG'),
                bookingDate: bookingDate || null
            };
            state.notifications.unshift(notif);
            if(state.notifications.length > 50) state.notifications.pop();
            localStorage.setItem('hotel_notifications', JSON.stringify(state.notifications));
            renderHeader(); // Refresh header to show badge
            try { updateNotifBadge(); } catch (e) {}
        }

        // رقم الجرس = الإشعارات الجديدة فقط (اللي المستخدم لسه ما فتحش الجرس بعدها). الإشعارات نفسها بتفضل في القايمة لحد ما تتمسح.
        function _notifSeenId() {
            try { return Number(localStorage.getItem('hotel_notif_seen')) || 0; } catch (e) { return 0; }
        }
        function _unreadNotifCount() {
            const seen = _notifSeenId();
            return (state.notifications || []).filter(n => (Number(n.id) || 0) > seen).length;
        }
        function _markNotificationsSeen() {
            try {
                const ids = (state.notifications || []).map(n => Number(n.id) || 0);
                if (ids.length) localStorage.setItem('hotel_notif_seen', String(Math.max.apply(null, ids)));
            } catch (e) {}
            try { updateNotifBadge(); } catch (e) {}
        }

        // تحديث رقم الجرس فورًا بدون إعادة رسم الصفحة (عرض فقط)
        function updateNotifBadge() {
            const n = _unreadNotifCount();
            document.querySelectorAll('button[title="الإشعارات"]').forEach(btn => {
                let badge = btn.querySelector('.notif-count-badge');
                if (n <= 0) { if (badge) badge.remove(); return; }
                if (!badge) {
                    badge = document.createElement('span');
                    badge.className = 'notif-count-badge absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#6E1418] text-white text-[10px] font-black flex items-center justify-center leading-none';
                    btn.appendChild(badge);
                }
                badge.textContent = n;
            });
        }

        // حاوية رسائل الحذف في نص الشاشة (بتتعمل أول مرة تتطلب) — بدون كلاسات fixed/inset-0 عشان زر الرجوع ما يتعاملش معاها كشاشة
        function _getCenterToastContainer() {
            let c = document.getElementById('toast-center-container');
            if (!c) {
                c = document.createElement('div');
                c.id = 'toast-center-container';
                c.setAttribute('style', 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:10000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:16px;pointer-events:none');
                document.body.appendChild(c);
            }
            return c;
        }

        // opts.center = true: الرسالة تظهر في نص الشاشة وتفضل لحد ما المستخدم يقفلها بزر ✕ (بتُستخدم لرسائل حذف الحجز بس)
        function showToast(message, type, bookingDate, opts) {
            const center = !!(opts && opts.center);
            const container = center ? _getCenterToastContainer() : document.getElementById('toast-container');
            const toast = document.createElement('div');
            
            const bgClass = type === 'error' ? 'bg-red-50 border-red-200' : 'bg-emerald-50 border-emerald-200';
            const textClass = type === 'error' ? 'text-red-800' : 'text-emerald-800';
            const iconBg = type === 'error' ? 'bg-red-100 text-red-600' : 'bg-emerald-100 text-emerald-600';
            const progressClass = type === 'error' ? 'bg-red-400' : 'bg-emerald-400';
            const icon = type === 'error' ? 'trash-2' : 'check-circle';

            const clickableStyles = bookingDate
                ? 'cursor-pointer hover:shadow-2xl hover:scale-[1.01] active:scale-[0.99]'
                : '';
            const clickHint = bookingDate
                ? `<span class="text-[10px] font-medium opacity-60 mt-0.5 hidden md:block">اضغط لعرض التفاصيل</span>`
                : '';

            toast.className = `pointer-events-auto relative overflow-hidden px-2.5 py-1.5 pb-2 rounded-lg gap-2 md:px-3 md:py-2.5 md:pb-[14px] md:rounded-xl md:gap-2.5 border shadow-lg flex items-center animate-slide-up transition-transform duration-200 ${bgClass} ${clickableStyles}`;
            toast.innerHTML = `
                <div class="w-6 h-6 md:w-7 md:h-7 rounded-full ${iconBg} flex items-center justify-center shrink-0 toast-icon-pop">
                    <i data-lucide="${icon}" class="w-3.5 h-3.5 md:w-4 md:h-4"></i>
                </div>
                <div class="flex-1 min-w-0">
                    <p class="text-[11px] md:text-xs font-bold leading-snug truncate md:whitespace-normal md:overflow-visible md:text-clip ${textClass}">${escapeHtml(message)}</p>
                    ${clickHint}
                </div>
                <button type="button" class="toast-close-btn text-slate-400 hover:text-slate-600 w-5 h-5 md:w-6 md:h-6 flex items-center justify-center rounded-full hover:bg-black/5 transition-colors shrink-0">
                    <i data-lucide="x" class="w-3.5 h-3.5"></i>
                </button>
                <div class="absolute bottom-0 right-0 left-0 h-[2px] md:h-[3px] bg-black/10">
                    <div class="toast-progress-bar h-full ${progressClass}"></div>
                </div>
            `;

            if (bookingDate) {
                toast.addEventListener('click', function() {
                    dismissToast(toast);
                    showDayDetails(bookingDate);
                });
            }

            toast.querySelector('.toast-close-btn').addEventListener('click', function(e) {
                e.stopPropagation();
                dismissToast(toast);
            });
            
            if (center) {
                // نص الرسالة كامل (من غير قص) وبحجم أوضح، وبدون شريط التقدم لأنها مش بتختفي لوحدها
                toast.style.maxWidth = '22rem';
                toast.style.width = '100%';
                const _p = toast.querySelector('p');
                if (_p) { _p.classList.remove('truncate'); _p.classList.add('whitespace-normal'); _p.style.fontSize = '0.85rem'; }
                const _bar = toast.querySelector('.toast-progress-bar');
                if (_bar && _bar.parentElement) _bar.parentElement.remove();
                // حد أقصى 4 رسائل ظاهرة مع بعض
                while (container.children.length >= 4) container.firstElementChild.remove();
            }
            container.appendChild(toast);
            if(typeof lucide!=="undefined") refreshIcons(center ? 'toast-center-container' : 'toast-container'); // Ensure icons render
            
            // إخفاء تلقائي بعد 5 ثوانٍ (شريط التقدم أعلاه يتزامن مع نفس المدة)
            if (!center) toast._toastTimer = setTimeout(() => dismissToast(toast), 5000);
        }

        // إخفاء التوست بحركة fade-out ناعمة بدل الاختفاء المفاجئ
        function dismissToast(toast) {
            if (!toast || toast.dataset.dismissing === '1') return;
            toast.dataset.dismissing = '1';
            if (toast._toastTimer) clearTimeout(toast._toastTimer);
            toast.classList.remove('animate-slide-up');
            toast.classList.add('toast-fade-out');
            const remove = () => { if (toast && toast.parentElement) toast.remove(); };
            toast.addEventListener('animationend', remove, { once: true });
            setTimeout(remove, 400); // شبكة أمان في حال لم يُطلق animationend
        }

        function toggleNotificationsModal() {
            const modal = document.getElementById('notificationsModal');
            const list = document.getElementById('notificationsList');
            
            if(modal.classList.contains('hidden')) {
                if (state.notifications.length === 0) {
                    list.innerHTML = `
                        <div class="flex flex-col items-center justify-center h-64 text-slate-400">
                            <div class="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mb-4">
                                <i data-lucide="bell-off" class="w-8 h-8 text-slate-300"></i>
                            </div>
                            <p class="text-sm font-bold">لا توجد إشعارات جديدة</p>
                            <p class="text-xs mt-1 text-slate-400">سيتم عرض تحديثات النظام هنا</p>
                        </div>
                    `;
                } else {
                    list.innerHTML = state.notifications.map(n => {
                        const isClickable = !!n.bookingDate;
                        const clickableClass = isClickable ? 'cursor-pointer hover:bg-amber-50 active:bg-amber-100' : '';
                        const clickAttr = isClickable ? `onclick="document.getElementById('notificationsModal').classList.add('hidden'); showDayDetails('${n.bookingDate}')"` : '';
                        const hint = isClickable ? `<span class="text-[10px] text-[#A88A45] font-bold mt-1 flex items-center gap-1"><i data-lucide="eye" class="w-3 h-3"></i> اضغط لعرض تفاصيل الحجز</span>` : '';
                        return `
                        <div class="p-4 border-b border-slate-100 hover:bg-white transition-colors ${clickableClass}" ${clickAttr}>
                            <div class="flex items-start gap-4">
                                <div class="mt-1 w-2.5 h-2.5 rounded-full shrink-0 shadow-sm ${n.type === 'delete' ? 'bg-red-500 shadow-red-200' : 'bg-emerald-500 shadow-emerald-200'}"></div>
                                <div class="flex-1 min-w-0">
                                    <p class="text-sm text-slate-700 font-bold leading-relaxed">${escapeHtml(n.text)}</p>
                                    <p class="text-[11px] text-slate-400 mt-2 flex items-center gap-1 font-medium">
                                        <i data-lucide="clock" class="w-3 h-3"></i> ${n.date} - ${n.time}
                                    </p>
                                    ${hint}
                                </div>
                                ${isClickable ? `<div class="shrink-0 w-7 h-7 rounded-lg bg-amber-50 border border-amber-100 flex items-center justify-center text-[#A88A45]"><i data-lucide="chevron-left" class="w-4 h-4"></i></div>` : ''}
                            </div>
                        </div>
                    `}).join('');
                }
                if(typeof lucide!=="undefined") refreshIcons('notificationsModal');
                modal.classList.remove('hidden');
                _markNotificationsSeen();
            } else {
                modal.classList.add('hidden');
            }
        }

        function clearNotifications() {
            if(confirm("هل أنت متأكد من مسح سجل الإشعارات بالكامل؟")) {
                state.notifications = [];
                localStorage.setItem('hotel_notifications', JSON.stringify([]));
                toggleNotificationsModal(); 
                renderHeader();
                document.querySelectorAll('.notif-count-badge').forEach(el => el.remove());
            }
        }

        // --- تحميل مكتبة xlsx عند الحاجة فقط (لتسريع فتح التطبيق) ---
        let _xlsxLoadingPromise = null;
        function loadXlsxLibrary() {
            if (typeof XLSX !== 'undefined') return Promise.resolve();
            if (_xlsxLoadingPromise) return _xlsxLoadingPromise;
            _xlsxLoadingPromise = new Promise((resolve, reject) => {
                const s = document.createElement('script');
                s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
                s.onload = () => resolve();
                s.onerror = () => { _xlsxLoadingPromise = null; s.remove(); reject(new Error('xlsx load failed')); };
                document.head.appendChild(s);
            });
            return _xlsxLoadingPromise;
        }

        // --- تحميل ExcelJS عند الحاجة فقط (لتنسيق ملف الإكسيل: ألوان/حدود/RTL) ---
        let _exceljsLoadingPromise = null;
        function loadExcelJsLibrary() {
            if (typeof ExcelJS !== 'undefined') return Promise.resolve();
            if (_exceljsLoadingPromise) return _exceljsLoadingPromise;
            _exceljsLoadingPromise = new Promise((resolve, reject) => {
                const s = document.createElement('script');
                s.src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
                s.onload = () => resolve();
                s.onerror = () => { _exceljsLoadingPromise = null; s.remove(); reject(new Error('exceljs load failed')); };
                document.head.appendChild(s);
            });
            return _exceljsLoadingPromise;
        }

        // --- Export to Excel (منسّق) — لو تعذّر تحميل ExcelJS نرجع للتصدير البسيط القديم ---
        async function exportToExcel() {
            try {
                await loadExcelJsLibrary();
            } catch (e) {
                return _exportToExcelPlain();
            }
            try {
                const bookings = [...state.bookings].sort((a, b) =>
                    (a.startDate || '').localeCompare(b.startDate || '') || (a.startTime || '').localeCompare(b.startTime || ''));
                const toDate = d => {
                    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '');
                    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : '';
                };
                const tint = hex => { // لون فاتح من لون القاعة
                    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
                    if (!m) return null;
                    const n = parseInt(m[1], 16), mix = c => Math.round(c * 0.16 + 255 * 0.84);
                    const h = v => v.toString(16).padStart(2, '0');
                    return ('FF' + h(mix(n >> 16)) + h(mix((n >> 8) & 255)) + h(mix(n & 255))).toUpperCase();
                };

                const wb = new ExcelJS.Workbook();
                wb.creator = 'Resta Events';
                const ws = wb.addWorksheet('الحجوزات', {
                    views: [{ rightToLeft: true, state: 'frozen', ySplit: 3, showGridLines: false }],
                    pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0,
                                 margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 } }
                });

                const _withAdminNote = state.currentUserEmail === ADMIN_EMAIL;
                const cols = [
                    ['م', 6], ['اسم الشركة / الجهة', 32], ['القاعة', 20], ['من تاريخ', 14], ['إلى تاريخ', 14],
                    ['من وقت', 10], ['إلى وقت', 10], ['رقم الهاتف', 17], ['القائم بالحجز', 18],
                    ['ملاحظات', 42], ['روابط المرفقات', 30], ['تم الإنشاء بواسطة', 24], ['تاريخ الإنشاء', 14], ['الرقم المرجعي', 22]
                ].concat(_withAdminNote ? [['ملاحظات خاصة (الأدمن)', 42]] : []);
                ws.columns = cols.map(c => ({ width: c[1] }));
                const N = cols.length;
                const border = { style: 'thin', color: { argb: 'FFE2E8F0' } };
                const allBorders = { top: border, bottom: border, left: border, right: border };

                // سطر العنوان
                ws.mergeCells(1, 1, 1, N);
                const t = ws.getCell(1, 1);
                t.value = 'رستا بورسعيد — سجل الحجوزات';
                t.font = { name: 'Arial', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
                t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF6E1418' } };
                t.alignment = { horizontal: 'center', vertical: 'middle' };
                ws.getRow(1).height = 32;

                // سطر المعلومات
                ws.mergeCells(2, 1, 2, N);
                const info = ws.getCell(2, 1);
                info.value = 'تاريخ التصدير: ' + new Date().toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' }) +
                             '   |   عدد الحجوزات: ' + bookings.length;
                info.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF8F753A' } };
                info.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFBF6EA' } };
                info.alignment = { horizontal: 'center', vertical: 'middle' };
                ws.getRow(2).height = 22;

                // سطر رؤوس الأعمدة
                const head = ws.getRow(3);
                cols.forEach((c, i) => {
                    const cell = head.getCell(i + 1);
                    cell.value = c[0];
                    cell.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFA88A45' } };
                    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
                    cell.border = allBorders;
                });
                head.height = 26;

                bookings.forEach((b, i) => {
                    const hall = findHall(b.hallId);
                    const row = ws.getRow(4 + i);
                    const vals = [
                        i + 1,
                        b.companyName || '',
                        (hall && hall.name) || b.hallId || '',
                        toDate(b.startDate),
                        toDate(b.endDate || b.startDate),
                        b.startTime || '',
                        b.endTime || '',
                        b.phone ? String(b.phone) : '',
                        _empName(b) || '',
                        b.notes || '',
                        getBookingLinks(b).join('\n'),
                        b.createdBy || '',
                        toDate(b.createdAt ? String(b.createdAt).split('T')[0] : ''),
                        String(b.id || '')
                    ];
                    if (_withAdminNote) vals.push(getAdminNote(b));
                    const zebra = i % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
                    vals.forEach((v, k) => {
                        const cell = row.getCell(k + 1);
                        cell.value = v;
                        cell.font = { name: 'Arial', size: 10.5, bold: k === 1, color: { argb: k === 1 ? 'FF6E1418' : 'FF334155' } };
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebra } };
                        cell.border = allBorders;
                        const centered = [0, 2, 3, 4, 5, 6, 7, 12].includes(k);
                        cell.alignment = { horizontal: centered ? 'center' : 'right', vertical: 'middle', wrapText: true,
                                           readingOrder: 'rtl' };
                        if (k === 3 || k === 4 || k === 12) cell.numFmt = 'dd/mm/yyyy';
                        if (k === 7) { cell.numFmt = '@'; cell.alignment = { horizontal: 'center', vertical: 'middle' }; }
                        if (k === 13) cell.font = { name: 'Arial', size: 9, color: { argb: 'FF94A3B8' } };
                        if (k === 14) cell.font = { name: 'Arial', size: 10.5, color: { argb: 'FF5B21B6' } };
                    });
                    const hc = tint(hall && hall.dot);
                    if (hc) row.getCell(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: hc } };
                    row.getCell(3).font = { name: 'Arial', size: 10.5, bold: true, color: { argb: 'FF334155' } };
                    // ارتفاع الصف حسب طول الملاحظات
                    const lines = Math.max(1, Math.ceil(String(b.notes || '').length / 45), _withAdminNote ? Math.ceil(String(getAdminNote(b)).length / 45) : 0, getBookingLinks(b).length);
                    row.height = Math.min(120, Math.max(22, lines * 15 + 6));
                });

                ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + bookings.length, column: N } };
                ws.pageSetup.printTitlesRow = '3:3';

                const buf = await wb.xlsx.writeBuffer();
                const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'Resta_Bookings_' + new Date().toISOString().slice(0, 10) + '.xlsx';
                document.body.appendChild(a);
                a.click();
                setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 4000);
            } catch (e) {
                console.error('formatted excel export failed', e);
                return _exportToExcelPlain();
            }
        }

        // التصدير البسيط القديم (احتياطي)
        async function _exportToExcelPlain() {
            if (typeof XLSX === 'undefined') {
                try {
                    await loadXlsxLibrary();
                } catch (e) {
                    showToast('تعذر تحميل مكتبة التصدير، تحقق من الاتصال بالإنترنت', 'error');
                    return;
                }
            }
            const bookings = [...state.bookings].sort((a, b) => new Date(a.startDate) - new Date(b.startDate));

            const _adm = state.currentUserEmail === ADMIN_EMAIL;
            const wsData = [
                ["الرقم المرجعي", "اسم الشركة/الجهة", "القاعة", "من تاريخ", "إلى تاريخ",
                 "من وقت", "إلى وقت", "رقم الهاتف", "القائم بالحجز",
                 "ملاحظات", "روابط المرفقات", "تم الإنشاء بواسطة", "تاريخ الإنشاء", ...(_adm ? ["ملاحظات خاصة (الأدمن)"] : [])],
                ...bookings.map(b => [
                    b.id        || '',
                    b.companyName || '',
                    findHall(b.hallId)?.name || b.hallId || '',
                    b.startDate || '',
                    b.endDate   || '',
                    b.startTime || '',
                    b.endTime   || '',
                    b.phone     || '',
                    _empName(b)  || '',
                    (b.notes    || '').replace(/\n/g, ' '),
                    getBookingLinks(b).join(' | '),
                    b.createdBy || '',
                    b.createdAt ? b.createdAt.split('T')[0] : '',
                    ...(_adm ? [getAdminNote(b).replace(/\n/g, ' ')] : [])
                ])
            ];

            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.aoa_to_sheet(wsData);

            ws['!cols'] = [
                {wch:30},{wch:25},{wch:18},{wch:13},{wch:13},
                {wch:10},{wch:10},{wch:15},{wch:18},
                {wch:30},{wch:30},{wch:25},{wch:13}
            ];
            if (_adm) ws['!cols'].push({wch:30});

            XLSX.utils.book_append_sheet(wb, ws, 'الحجوزات');
            XLSX.writeFile(wb, 'Resta_Bookings_' + new Date().toISOString().slice(0,10) + '.xlsx');
        }

        // --- Auth Functions ---
        function authErrorMessage(err) {
            const code = (err && err.code) || '';
            if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-login-credentials', 'auth/invalid-email'].includes(code)) {
                return 'البريد الإلكتروني أو كلمة المرور غير صحيحة!';
            }
            if (code === 'auth/too-many-requests') return 'محاولات كثيرة خاطئة. انتظر قليلًا ثم حاول مرة أخرى.';
            if (code === 'auth/network-request-failed') return 'تعذر الاتصال بالإنترنت. تأكد من الشبكة وحاول مرة أخرى.';
            if (code === 'auth/user-disabled') return 'هذا الحساب موقوف. يرجى التواصل مع المدير.';
            if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
                return 'طريقة الدخول هذه غير مفعّلة في Firebase Authentication. يرجى التواصل مع المدير.';
            }
            return 'تعذر تسجيل الدخول: ' + ((err && err.message) || code || 'خطأ غير معروف');
        }

        // هل الحساب مفعّل من المدير؟ (موجود في allowedUsers). الأدمن مستثنى — القواعد بتعرّفه بالإيميل.
        async function isAccountAllowed(email) {
            if (email === ADMIN_EMAIL) return true;
            try {
                const snap = await db.ref('allowedUsers/' + emailKey(email)).once('value');
                return snap.exists();
            } catch (e) {
                return false;
            }
        }

        async function handleLogin(e) {
            e.preventDefault();
            const email = document.getElementById('loginEmail').value.trim().toLowerCase();
            const password = document.getElementById('loginPassword').value;

            if (!email || !password) return;

            const submitBtn = e.target.querySelector('button[type="submit"]');
            if (submitBtn) submitBtn.disabled = true;
            try {
                const cred = await auth.signInWithEmailAndPassword(email, password);
                const signedEmail = (cred.user.email || email).toLowerCase();
                if (!(await isAccountAllowed(signedEmail))) {
                    await auth.signOut();
                    alert('هذا الحساب غير مفعّل في النظام. يرجى التواصل مع المدير.');
                    return;
                }
                performLogin(signedEmail);
            } catch (err) {
                alert(authErrorMessage(err));
            } finally {
                if (submitBtn) submitBtn.disabled = false;
            }
        }

        function performLogin(email) {
            state.currentUserEmail = email;
            state.isLoggedIn = true;
            localStorage.setItem('hotel_app_email', email);
            document.getElementById('loginModal').style.display = 'none';
            document.getElementById('app').style.display = 'block';
            render();
            if (CLOUD_ENABLED) setupRealtimeSync();
            offerBiometricSetup(email);
        }

        // الزائر = جلسة Firebase مجهولة (Anonymous) — قواعد الأمان تسمح لها بالقراءة فقط
        // ─── اسم الزائر: بيتسأل عليه عند الدخول كزائر ويتحفظ على الجهاز عشان ما يكتبوش كل مرة ───
        const GUEST_NAME_KEY = 'hotel_guest_name';
        function _cleanGuestName(n) { return String(n || '').replace(/\s+/g, ' ').trim().slice(0, 30); }
        function getGuestName() {
            try { return _cleanGuestName(localStorage.getItem(GUEST_NAME_KEY)); } catch (e) { return ''; }
        }
        function setGuestName(n) {
            try { localStorage.setItem(GUEST_NAME_KEY, _cleanGuestName(n)); } catch (e) {}
        }
        // نافذة بسيطة لطلب الاسم (من غير prompt() لأنه مش مدعوم في كل تطبيقات WebView). بترجع الاسم أو null لو اتلغت
        function askGuestName(prefill) {
            return new Promise(resolve => {
                const old = document.getElementById('guestNameOverlay');
                if (old) old.remove();
                const wrap = document.createElement('div');
                wrap.id = 'guestNameOverlay';
                wrap.setAttribute('style', 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,23,42,.6)');
                wrap.innerHTML = `
                    <form class="bg-white w-full max-w-sm rounded-3xl p-6 shadow-2xl" style="direction:rtl" autocomplete="off">
                        <h3 class="text-lg font-black text-slate-800 mb-1">أهلاً بك 👋</h3>
                        <p class="text-sm text-slate-500 mb-4 font-bold">اكتب اسمك للدخول كزائر</p>
                        <input id="guestNameInput" type="text" maxlength="30" value="${escapeHtml(prefill || '')}" placeholder="الاسم"
                            class="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-slate-800 font-bold outline-none focus:border-[#A88A45]">
                        <p id="guestNameErr" class="hidden text-xs font-bold text-red-500 mt-2">من فضلك اكتب اسمك</p>
                        <div class="flex gap-2 mt-5">
                            <button type="submit" class="flex-1 bg-[#6E1418] text-white font-bold py-3 rounded-xl">دخول</button>
                            <button type="button" id="guestNameCancel" class="px-5 bg-slate-100 text-slate-600 font-bold py-3 rounded-xl">إلغاء</button>
                        </div>
                    </form>`;
                document.body.appendChild(wrap);
                const input = wrap.querySelector('#guestNameInput');
                const done = v => { wrap.remove(); resolve(v); };
                wrap.querySelector('form').addEventListener('submit', e => {
                    e.preventDefault();
                    const v = _cleanGuestName(input.value);
                    if (!v) { wrap.querySelector('#guestNameErr').classList.remove('hidden'); input.focus(); return; }
                    done(v);
                });
                wrap.querySelector('#guestNameCancel').addEventListener('click', () => done(null));
                setTimeout(() => { try { input.focus(); input.select(); } catch (e) {} }, 50);
            });
        }

        async function loginAsGuest() {
            try {
                const gname = await askGuestName(getGuestName());
                if (!gname) return; // اتلغى — يفضل في شاشة الدخول
                setGuestName(gname);
                const cur = auth.currentUser;
                if (!cur || !cur.isAnonymous) await auth.signInAnonymously();
                performLogin(GUEST_EMAIL);
            } catch (err) {
                alert(authErrorMessage(err));
            }
        }

        // force=true: خروج كامل وإنهاء جلسة Firebase (يُستخدم عند إيقاف الحساب أو انتهاء الصلاحية).
        // خروج عادي: لو البصمة مفعّلة لهذا المستخدم على الجهاز نُبقي جلسة Firebase (مقفولة بالبصمة)
        // عشان الدخول بالبصمة يفضل شغال؛ وإلا بننهي الجلسة بالكامل. جلسة الزائر بتتحفظ لإعادة استخدامها.
        // إظهار/إخفاء كلمة المرور في شاشة الدخول (العين + الـ checkbox بيتزامنوا)
        function _setLoginPwVisible(show) {
            const inp = document.getElementById('loginPassword');
            if (!inp) return;
            inp.type = show ? 'text' : 'password';
            const cb = document.getElementById('loginPwShow'); if (cb) cb.checked = !!show;
            const on = document.getElementById('pwEyeOn'), off = document.getElementById('pwEyeOff');
            if (on) on.classList.toggle('hidden', !!show);
            if (off) off.classList.toggle('hidden', !show);
        }

        function logout(force) {
            if (CLOUD_ENABLED) teardownRealtimeSync();
            stopPresence();
            stopChat();
            stopGroupChat();
            stopAvatarListener();
            const prevEmail = state.currentUserEmail;
            state.currentUserEmail = '';
            state.isLoggedIn = false;
            localStorage.removeItem('hotel_app_email');
            hideBiometricLockScreen();
            document.getElementById('loginModal').style.display = 'flex';
            document.getElementById('app').style.display = 'none';
            document.getElementById('loginEmail').value = '';
            document.getElementById('loginPassword').value = '';
            _setLoginPwVisible(false);

            const stored = getBiometricCredential();
            const keepSession = !force && prevEmail && (
                prevEmail === GUEST_EMAIL || (stored && stored.email === prevEmail)
            );
            if (!keepSession) auth.signOut().catch(() => {});
            updateLoginScreenBiometricButton();
        }

        // ===================== Auto Logout (خروج تلقائي بعد فترة عدم نشاط) =====================
        // إضافة مستقلة لا تعدّل أي منطق أو تصميم موجود: بتسجّل خروج المستخدم تلقائيًا
        // لو التطبيق فضل بدون أي تفاعل (لمس/ضغط/كتابة) أو بدون ظهور على الشاشة
        // لمدة أطول من AUTO_LOGOUT_MINUTES. تعمل نفس الطريقة سواء اتفتح من متصفح
        // عادي أو من داخل تطبيق الأندرويد (WebView).
        const AUTO_LOGOUT_MINUTES = 3; // غيّر الرقم ده لتعديل مدة الخمول المسموحة
        const AUTO_LOGOUT_MS = AUTO_LOGOUT_MINUTES * 60 * 1000;
        const LAST_ACTIVITY_KEY = 'hotel_last_activity_ts';
        let _lastActivityWriteAt = 0;

        function recordActivityTimestamp() {
            if (!state.isLoggedIn) return;
            const now = Date.now();
            // لتقليل عدد الكتابات على localStorage وقت الحركة المستمرة (mousemove/scroll)
            if (now - _lastActivityWriteAt < 5000) return;
            _lastActivityWriteAt = now;
            localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
        }

        function checkAutoLogout() {
            if (!state.isLoggedIn) return;
            const last = parseInt(localStorage.getItem(LAST_ACTIVITY_KEY) || '0', 10);
            if (last && (Date.now() - last) > AUTO_LOGOUT_MS) {
                logout();
            } else {
                recordActivityTimestamp();
            }
        }

        ['click', 'keydown', 'touchstart', 'mousemove', 'scroll'].forEach(function(evt) {
            document.addEventListener(evt, recordActivityTimestamp, { passive: true });
        });

        document.addEventListener('visibilitychange', function() {
            if (document.visibilityState === 'visible') {
                // التطبيق ظهر تاني (سواء اترجع من الخلفية في الأندرويد أو رجّع تاب في المتصفح)
                checkAutoLogout();
            } else {
                // هيتم اعتبار وقت الاختفاء كآخر نشاط، عشان لو رجع بعد وقت طويل يتسجل خروجه
                recordActivityTimestamp();
            }
        });

        window.addEventListener('DOMContentLoaded', function() {
            // نفحص الخمول أولاً (لو التطبيق اتفتح بعد أكتر من المدة المسموحة → خروج) قبل ما نسجّل نشاط جديد،
            // وإلا فتح التطبيق بعد قتل الـ WebView كان بيصفّر مؤقت الخمول ويمنع الخروج التلقائي.
            // (checkAutoLogout بتسجّل النشاط بنفسها لو مفيش خمول)
            checkAutoLogout();
        });

        setInterval(checkAutoLogout, 60 * 1000);
        // ===================== End Auto Logout =====================

        // ===================== Biometric (Fingerprint / Face ID) Login =====================
        // نظام دخول بالبصمة على مستوى الجهاز: بعد أول تسجيل دخول ناجح بكلمة المرور،
        // نعرض على المستخدم تفعيل البصمة. لو وافق، نسجل بيانات اعتماد محليًا على هذا
        // الجهاز فقط. في المرات القادمة، بدل عرض شاشة الدخول العادية مباشرة نطلب تحقق
        // بالبصمة، ولو نجح نفتح التطبيق تلقائيًا بدون أي نقر على زر الدخول.
        // فيه مساران للتحقق:
        //  1) جسر تطبيق أندرويد الأصلي (WebView) عبر window.Android.authenticateBiometric()
        //     - يُستخدم تلقائيًا لو التطبيق شغال جوه تطبيق أندرويد يوفر الجسر ده.
        //  2) WebAuthn (Platform Authenticator) للمتصفحات العادية على الموبايل/الديسكتوب.
        // ملحوظة: الاتنين تحقق محلي على مستوى الجهاز وليس تحقق مركزي عبر سيرفر، وهو
        // مناسب تمامًا لطبيعة النظام الحالي (لا يوجد باك إند مصادقة).

        function bufferToBase64url(buffer) {
            const bytes = new Uint8Array(buffer);
            let str = '';
            for (let i = 0; i < bytes.byteLength; i++) str += String.fromCharCode(bytes[i]);
            return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        }
        function base64urlToBuffer(base64url) {
            const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
            const base64 = (base64url + pad).replace(/-/g, '+').replace(/_/g, '/');
            const raw = atob(base64);
            const buffer = new ArrayBuffer(raw.length);
            const bytes = new Uint8Array(buffer);
            for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
            return buffer;
        }

        // --- جسر تطبيق أندرويد الأصلي (WebView) ---
        function hasAndroidBiometricBridge() {
            return !!(window.Android && typeof window.Android.authenticateBiometric === 'function');
        }

        // متصفح كمبيوتر (مش تطبيق الأندرويد ولا متصفح موبايل): الدخول بالبصمة/Windows Hello متعطّل هنا
        function _isDesktopBrowser() {
            return !hasAndroidBiometricBridge() && !/Android|iPhone|iPad|iPod|Mobile|;\s*wv\)/i.test(navigator.userAgent || '');
        }

        let _androidBiometricResolver = null;
        let _androidBiometricPromise = null;

        function _biometricLockVisible() {
            const el = document.getElementById('biometricLockScreen');
            return !!el && !el.classList.contains('hidden');
        }

        // دالة لطلب البصمة من تطبيق الأندرويد (بترجع Promise تتحل لما يوصل الرد)
        function requestBiometricAuth() {
            if (!hasAndroidBiometricBridge()) {
                console.log('هذه الميزة متاحة فقط داخل تطبيق الأندرويد.');
                return Promise.resolve(false);
            }
            // فيه طلب شغال بالفعل: نرجّع نفس الـ Promise بدل ما نفتح نافذة بصمة تانية ونضيّع الرد الأصلي
            if (_androidBiometricPromise) return _androidBiometricPromise;

            let resolveFn, timer;
            const p = new Promise(r => { resolveFn = r; });
            _androidBiometricPromise = p;
            _androidBiometricResolver = (v) => {
                clearTimeout(timer);
                _androidBiometricResolver = null;
                _androidBiometricPromise = null;
                resolveFn(!!v);
            };
            // لو الرد ما وصلش خالص من التطبيق الأصلي، ما نفضلش معلّقين: نظهر أزرار "إعادة المحاولة / كلمة المرور"
            timer = setTimeout(() => { if (_androidBiometricPromise === p && _androidBiometricResolver) _androidBiometricResolver(false); }, 60000);
            try {
                window.Android.authenticateBiometric();
            } catch (e) {
                console.warn('authenticateBiometric threw:', e);
                if (_androidBiometricResolver) _androidBiometricResolver(false);
            }
            return p;
        }

        // هذه الدالة يستدعيها تطبيق الأندرويد تلقائيًا بعد عملية البصمة
        function onBiometricResult(success, message) {
            // قيم الفشل الصريحة فقط (بما فيها النص 'false' اللي كان بيتحسب نجاح بالغلط)
            const ok = !(success === false || success === 'false' || success === 0 || success === '0' || success == null || success === '');
            if (_androidBiometricResolver) {
                _androidBiometricResolver(ok);
            } else if (ok && _biometricLockVisible()) {
                // رد نجاح وصل متأخر (بعد انتهاء مهلة الانتظار أو بعد فقدان الطلب) والشاشة لسه مقفولة
                unlockApp();
            }
            if (!ok && message) {
                console.warn('Biometric auth failed:', message);
            }
        }

        async function isBiometricAvailable() {
            if (hasAndroidBiometricBridge()) return true;
            if (_isDesktopBrowser()) return false;
            try {
                return !!(window.PublicKeyCredential &&
                    typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function' &&
                    await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
            } catch (_) {
                return false;
            }
        }

        function getBiometricCredential() {
            const credId = localStorage.getItem('hotel_biometric_cred_id');
            const email  = localStorage.getItem('hotel_biometric_email');
            return (credId && email) ? { credId, email } : null;
        }

        function isBiometricRegisteredForCurrentUser() {
            const stored = getBiometricCredential();
            return !!(stored && stored.email === state.currentUserEmail);
        }

        function removeBiometricCredential() {
            localStorage.removeItem('hotel_biometric_cred_id');
            localStorage.removeItem('hotel_biometric_email');
        }

        async function offerBiometricSetup(email) {
            if (!email || email === GUEST_EMAIL) return;
            const existing = getBiometricCredential();
            if (existing && existing.email === email) return; // مفعّلة بالفعل لنفس المستخدم على هذا الجهاز
            if (!(await isBiometricAvailable())) return;
            showBiometricSetupPrompt(email);
        }

        function showBiometricSetupPrompt(email) {
            const existingModal = document.getElementById('biometricSetupModal');
            if (existingModal) existingModal.remove();
            const modal = document.createElement('div');
            modal.id = 'biometricSetupModal';
            modal.className = 'fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/60 backdrop-blur-md p-4';
            modal.innerHTML = `
                <div class="bg-white rounded-[2rem] p-8 max-w-sm w-full shadow-2xl animate-fade-in text-center">
                    <div class="w-20 h-20 bg-gradient-to-br from-slate-50 to-slate-100 rounded-[1.5rem] mx-auto mb-5 flex items-center justify-center border border-slate-200">
                        <i data-lucide="fingerprint" class="w-10 h-10 text-[#6E1418]"></i>
                    </div>
                    <h3 class="text-xl font-black text-[#6E1418] mb-2">تفعيل الدخول بالبصمة</h3>
                    <p class="text-sm text-slate-500 mb-6">هل تريد استخدام بصمتك لتسجيل الدخول تلقائيًا في المرات القادمة على هذا الجهاز؟</p>
                    <div class="flex gap-3">
                        <button id="biometricSetupSkip" class="flex-1 bg-slate-50 hover:bg-slate-100 text-slate-600 font-bold py-3 rounded-xl border border-slate-200 transition-all">لاحقًا</button>
                        <button id="biometricSetupConfirm" class="flex-1 bg-[#6E1418] hover:bg-[#5a1013] text-white font-bold py-3 rounded-xl shadow-lg shadow-[#6E1418]/30 transition-all">تفعيل</button>
                    </div>
                </div>`;
            document.body.appendChild(modal);
            if (typeof lucide !== 'undefined') refreshIcons('biometricSetupModal');
            document.getElementById('biometricSetupSkip').onclick = () => modal.remove();
            document.getElementById('biometricSetupConfirm').onclick = async () => {
                modal.remove();
                await registerBiometric(email);
                render();
                updateLoginScreenBiometricButton();
            };
        }

        async function registerBiometric(email) {
            try {
                if (hasAndroidBiometricBridge()) {
                    // تأكيد فوري إن البصمة شغالة على الجهاز قبل تفعيلها في التطبيق
                    const ok = await requestBiometricAuth();
                    if (!ok) throw new Error('android biometric test failed');
                    localStorage.setItem('hotel_biometric_cred_id', 'android-native');
                    localStorage.setItem('hotel_biometric_email', email);
                    showToast('تم تفعيل الدخول بالبصمة على هذا الجهاز ✅', 'success');
                    return;
                }
                const challenge = crypto.getRandomValues(new Uint8Array(32));
                const userId = new TextEncoder().encode(email);
                const publicKey = {
                    challenge,
                    rp: { name: 'Resta Events Booking' },
                    user: { id: userId, name: email, displayName: email.split('@')[0] },
                    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
                    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
                    timeout: 60000,
                    attestation: 'none'
                };
                const cred = await navigator.credentials.create({ publicKey });
                if (!cred) throw new Error('no credential returned');
                localStorage.setItem('hotel_biometric_cred_id', bufferToBase64url(cred.rawId));
                localStorage.setItem('hotel_biometric_email', email);
                showToast('تم تفعيل الدخول بالبصمة على هذا الجهاز ✅', 'success');
            } catch (err) {
                console.error('Biometric registration error:', err);
                showToast('تعذر تفعيل البصمة على هذا الجهاز', 'error');
            }
        }

        async function toggleBiometricForCurrentUser() {
            if (isBiometricRegisteredForCurrentUser()) {
                removeBiometricCredential();
                showToast('تم إلغاء الدخول بالبصمة على هذا الجهاز', 'success');
                render();
            } else {
                await registerBiometric(state.currentUserEmail);
                render();
            }
            updateLoginScreenBiometricButton();
        }

        async function tryBiometricLogin() {
            const stored = getBiometricCredential();
            if (!stored || stored.email !== state.currentUserEmail) return false;
            try {
                if (hasAndroidBiometricBridge()) {
                    return await requestBiometricAuth();
                }
                const challenge = crypto.getRandomValues(new Uint8Array(32));
                const publicKey = {
                    challenge,
                    allowCredentials: [{ id: base64urlToBuffer(stored.credId), type: 'public-key' }],
                    userVerification: 'required',
                    timeout: 60000
                };
                const assertion = await navigator.credentials.get({ publicKey });
                return !!assertion;
            } catch (err) {
                console.warn('Biometric login failed or cancelled:', err);
                return false;
            }
        }

        // إظهار/إخفاء أيقونة البصمة في شاشة تسجيل الدخول الأولى حسب توفر البصمة
        // ووجود بصمة مسجّلة بالفعل على هذا الجهاز
        async function updateLoginScreenBiometricButton() {
            const btn = document.getElementById('loginScreenBiometricBtn');
            if (!btn) return;
            const stored = getBiometricCredential();
            if (stored && await isBiometricAvailable()) {
                btn.classList.remove('hidden');
            } else {
                btn.classList.add('hidden');
            }
        }

        // الدخول مباشرة بالبصمة من شاشة تسجيل الدخول الأولى (بدون كتابة إيميل/باسورد)
        async function loginWithBiometricFromLoginScreen() {
            const stored = getBiometricCredential();
            if (!stored) {
                showToast('لا يوجد بصمة مسجلة على هذا الجهاز بعد', 'error');
                return;
            }
            const fbUser = await authReadyPromise.then(() => auth.currentUser);
            if (!fbUser || fbUser.isAnonymous || (fbUser.email || '').toLowerCase() !== stored.email) {
                showToast('انتهت جلسة الدخول على هذا الجهاز. سجّل الدخول بكلمة المرور مرة واحدة ثم استخدم البصمة.', 'error');
                return;
            }
            const btn = document.getElementById('loginScreenBiometricBtn');
            if (btn) btn.disabled = true;
            state.currentUserEmail = stored.email;
            const ok = await tryBiometricLogin();
            if (btn) btn.disabled = false;
            if (ok) {
                performLogin(stored.email);
            } else {
                showToast('تعذر التحقق من البصمة، حاول تسجيل الدخول بكلمة المرور', 'error');
            }
        }

        function unlockApp() {
            hideBiometricLockScreen();
            document.getElementById('loginModal').style.display = 'none';
            document.getElementById('app').style.display = 'block';
            render();
            if (CLOUD_ENABLED) setupRealtimeSync();
        }

        async function attemptAutoUnlock() {
            const stored = getBiometricCredential();
            const canTryBiometric = stored && stored.email === state.currentUserEmail &&
                state.currentUserEmail !== GUEST_EMAIL && await isBiometricAvailable();

            if (canTryBiometric) {
                showBiometricLockScreen();
                const ok = await tryBiometricLogin();
                if (ok) {
                    unlockApp();
                } else {
                    showBiometricFallback();
                }
            } else {
                unlockApp();
            }
        }

        function showBiometricLockScreen() {
            document.getElementById('loginModal').style.display = 'none';
            document.getElementById('app').style.display = 'none';
            const screen = document.getElementById('biometricLockScreen');
            screen.classList.remove('hidden');
            document.getElementById('biometricLockStatus').textContent = 'استخدم بصمتك لفتح التطبيق...';
            document.getElementById('biometricLockActions').classList.add('hidden');
            if (typeof lucide !== 'undefined') refreshIcons('biometricLockScreen');
        }

        function hideBiometricLockScreen() {
            const screen = document.getElementById('biometricLockScreen');
            if (screen) screen.classList.add('hidden');
        }

        function showBiometricFallback() {
            document.getElementById('biometricLockStatus').textContent = 'تعذر التحقق من البصمة';
            document.getElementById('biometricLockActions').classList.remove('hidden');
            if (typeof lucide !== 'undefined') refreshIcons('biometricLockScreen');
        }

        async function retryBiometricUnlock() {
            document.getElementById('biometricLockStatus').textContent = 'استخدم بصمتك لفتح التطبيق...';
            document.getElementById('biometricLockActions').classList.add('hidden');
            const ok = await tryBiometricLogin();
            if (ok) {
                unlockApp();
            } else {
                showBiometricFallback();
            }
        }

        function useBiometricFallbackPassword() {
            hideBiometricLockScreen();
            document.getElementById('loginModal').style.display = 'flex';
        }
        // ===================== End Biometric Login =====================

        // --- Admin Functions ---
        async function toggleUsersModal() {
            if (state.currentUserEmail !== ADMIN_EMAIL) {
                alert("غير مصرح لك بالدخول!");
                return;
            }
            await Promise.all([loadUsersDirectory(), loadAdminUserPhotos()]);
            document.getElementById('usersModal').classList.remove('hidden');
            renderUsersTable();
        }

        async function loadAdminUserPhotos() {
            try {
                const snap = await db.ref('userPhotos').once('value');
                const val = snap.val() || {};
                adminUserPhotos = {};
                Object.keys(val).forEach(k => { if (val[k] && val[k].url) adminUserPhotos[k] = val[k].url; });
            } catch (err) {
                console.warn('loadAdminUserPhotos failed:', err && err.code);
                adminUserPhotos = {};
            }
        }

        // دليل المستخدمين المفعّلين (allowedUsers): بريد + تاريخ فقط — كلمات السر عند Firebase Auth وليست عندنا
        async function loadUsersDirectory() {
            try {
                const snap = await db.ref('allowedUsers').once('value');
                const val = snap.val() || {};
                const list = Object.keys(val).map(k => ({
                    email: (val[k] && val[k].email) || k.replace(/,/g, '.'),
                    createdAt: (val[k] && val[k].createdAt) || null
                }));
                if (!list.find(u => u.email === ADMIN_EMAIL)) list.unshift({ email: ADMIN_EMAIL, createdAt: null });
                list.sort((x, y) => (x.email === ADMIN_EMAIL ? -1 : y.email === ADMIN_EMAIL ? 1 : x.email.localeCompare(y.email)));
                state.users = list;
            } catch (err) {
                showToast('تعذر تحميل قائمة المستخدمين: ' + err.message, 'error');
            }
        }

        function renderUsersTable() {
            const tbody = document.getElementById('usersTableBody');
            tbody.innerHTML = state.users.map(user => `
                <tr class="transition-colors hover:bg-slate-50">
                    <td class="font-bold text-slate-800" style="direction: ltr;">
                        <div class="flex items-center gap-2">
                            <button type="button" data-email="${escapeHtml(user.email)}" onclick="pickAccountAvatar(this.dataset.email)" class="w-8 h-8 rounded-full overflow-hidden shrink-0 ring-1 ring-[#A88A45]/50 bg-[#6E1418]/10 text-[#6E1418] flex items-center justify-center hover:ring-2 transition-all" title="تغيير صورة هذا الحساب">
                                ${adminUserPhotos[emailKey(user.email)]
                                    ? `<img src="${escapeHtml(adminUserPhotos[emailKey(user.email)])}" alt="" class="w-full h-full object-cover">`
                                    : `<span class="font-black text-sm leading-none">${escapeHtml((user.email || '?').charAt(0).toUpperCase())}</span>`}
                            </button>
                            <span class="truncate">${escapeHtml(user.email)}</span>
                        </div>
                    </td>
                    <td class="text-sm text-slate-500 font-medium">${user.createdAt ? new Date(user.createdAt).toLocaleDateString('ar-EG') : '—'}</td>
                    <td class="flex items-center gap-2 justify-end">
                        <button data-email="${escapeHtml(user.email)}" onclick="sendUserPasswordReset(this.dataset.email)" class="p-2 text-blue-600 hover:bg-blue-100 rounded-lg transition-colors" title="إرسال رابط إعادة تعيين كلمة المرور">
                            <i data-lucide="key" class="w-4 h-4"></i>
                        </button>
                        ${user.email !== ADMIN_EMAIL ? `
                            <button data-email="${escapeHtml(user.email)}" onclick="deleteUser(this.dataset.email)" class="p-2 text-red-600 hover:bg-red-100 rounded-lg transition-colors" title="إيقاف المستخدم">
                                <i data-lucide="trash-2" class="w-4 h-4"></i>
                            </button>
                        ` : '<span class="text-xs font-bold text-white bg-slate-800 px-3 py-1 rounded-full mx-2">أدمن النظام</span>'}
                    </td>
                </tr>
            `).join('');
            // نفس البيانات على شكل كروت (بتظهر على الموبايل بدل الجدول)
            const ucards = document.getElementById('usersCards');
            if (ucards) {
                ucards.innerHTML = state.users.map(user => `
                    <div class="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                        <div class="flex items-center gap-3" style="direction: ltr;">
                            <button type="button" data-email="${escapeHtml(user.email)}" onclick="pickAccountAvatar(this.dataset.email)" class="w-11 h-11 rounded-full overflow-hidden shrink-0 ring-1 ring-[#A88A45]/50 bg-[#6E1418]/10 text-[#6E1418] flex items-center justify-center" title="تغيير صورة هذا الحساب">
                                ${adminUserPhotos[emailKey(user.email)]
                                    ? `<img src="${escapeHtml(adminUserPhotos[emailKey(user.email)])}" alt="" class="w-full h-full object-cover">`
                                    : `<span class="font-black text-base leading-none">${escapeHtml((user.email || '?').charAt(0).toUpperCase())}</span>`}
                            </button>
                            <div class="min-w-0 font-bold text-slate-800 text-sm break-all text-left">${escapeHtml(user.email)}</div>
                        </div>
                        <div class="flex items-center justify-between gap-2 mt-3 pt-3 border-t border-slate-200">
                            <div class="text-xs">
                                <span class="block text-slate-400 font-bold mb-0.5">تاريخ التسجيل</span>
                                <span class="text-slate-700 font-bold">${user.createdAt ? new Date(user.createdAt).toLocaleDateString('ar-EG') : '—'}</span>
                            </div>
                            <div class="flex items-center gap-2">
                                <button data-email="${escapeHtml(user.email)}" onclick="sendUserPasswordReset(this.dataset.email)" class="p-2 text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors" title="إرسال رابط إعادة تعيين كلمة المرور">
                                    <i data-lucide="key" class="w-4 h-4"></i>
                                </button>
                                ${user.email !== ADMIN_EMAIL ? `
                                    <button data-email="${escapeHtml(user.email)}" onclick="deleteUser(this.dataset.email)" class="p-2 text-red-600 bg-red-50 hover:bg-red-100 rounded-lg transition-colors" title="إيقاف المستخدم">
                                        <i data-lucide="trash-2" class="w-4 h-4"></i>
                                    </button>
                                ` : '<span class="text-xs font-bold text-white bg-slate-800 px-3 py-1 rounded-full">أدمن النظام</span>'}
                            </div>
                        </div>
                    </div>
                `).join('');
            }
            if(typeof lucide!=="undefined") refreshIcons('usersModal');
        }

        async function deleteUser(email) {
            if (state.currentUserEmail !== ADMIN_EMAIL || email === ADMIN_EMAIL) return;
            if (!confirm(`هل أنت متأكد من إيقاف المستخدم ${email}؟ \nلن يتمكن من الدخول أو قراءة/كتابة أي بيانات بعد الآن.`)) return;
            try {
                // حذف الإدخال من allowedUsers يقطع صلاحيته فورًا من جهة قواعد الأمان
                await db.ref('allowedUsers/' + emailKey(email)).remove();
                state.users = state.users.filter(u => u.email !== email);
                renderUsersTable();
                showToast(`تم إيقاف المستخدم ${email}. (لحذف الحساب نهائيًا: Firebase Console ← Authentication)`, 'success');
            } catch (err) {
                showToast('تعذر إيقاف المستخدم: ' + err.message, 'error');
            }
        }

        // لا يمكن للأدمن قراءة/تعيين كلمة سر مستخدم آخر (وده أفضل أمنيًا) — بنبعت له رابط إعادة تعيين على بريده
        async function sendUserPasswordReset(email) {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            if (!confirm(`سيتم إرسال رابط إعادة تعيين كلمة المرور إلى:\n${email}\nهل تريد المتابعة؟`)) return;
            try {
                await auth.sendPasswordResetEmail(email);
                showToast(`تم إرسال رابط إعادة تعيين كلمة المرور إلى ${email}`, 'success');
            } catch (err) {
                showToast('تعذر إرسال الرابط: ' + authErrorMessage(err), 'error');
            }
        }

        // Firebase Auth instance ثانوي: بيسمح للأدمن ينشئ حساب جديد من غير ما يتسجّل خروجه هو
        let _secondaryApp = null;
        function getSecondaryAuth() {
            if (!_secondaryApp) _secondaryApp = firebase.initializeApp(firebaseConfig, 'SecondaryAuth');
            return _secondaryApp.auth();
        }

        async function addNewUser() {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;

            const emailInput = document.getElementById('newUserEmail');
            const passInput  = document.getElementById('newUserPassword');
            const email    = (emailInput.value || '').trim().toLowerCase();
            const password = (passInput.value  || '').trim();

            // Validation: missing fields
            if (!email || !password) {
                showToast('يرجى إدخال البريد الإلكتروني وكلمة المرور.', 'error');
                return;
            }

            // Validation: email format
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(email)) {
                showToast('البريد الإلكتروني غير صحيح. يرجى إدخال بريد صحيح.', 'error');
                return;
            }

            // Validation: password strength (Firebase الحد الأدنى 6)
            if (password.length < 8) {
                showToast('كلمة المرور يجب ألا تقل عن 8 أحرف.', 'error');
                return;
            }

            // Validation: duplicate email
            if (state.users.find(u => u.email === email)) {
                showToast('هذا البريد الإلكتروني مسجل مسبقاً في النظام.', 'error');
                return;
            }

            let existedInAuth = false;
            const secAuth = getSecondaryAuth();
            try {
                try {
                    await secAuth.createUserWithEmailAndPassword(email, password);
                } catch (err) {
                    if (err.code === 'auth/email-already-in-use') existedInAuth = true;
                    else throw err;
                } finally {
                    try { await secAuth.signOut(); } catch (e) {}
                }

                const createdAt = new Date().toISOString();
                await db.ref('allowedUsers/' + emailKey(email)).set({ email, createdAt, createdBy: ADMIN_EMAIL });
                state.users.push({ email, createdAt });
                renderUsersTable();

                emailInput.value = '';
                passInput.value  = '';

                if (existedInAuth) {
                    showToast(`الحساب (${email}) كان موجودًا؛ تم تفعيله بكلمة مروره السابقة. استخدم زر المفتاح لإعادة التعيين إن لزم.`, 'success');
                } else {
                    showToast(`تم إنشاء حساب المستخدم (${email}) بنجاح ✓`, 'success');
                }
            } catch (err) {
                showToast('تعذر إنشاء الحساب: ' + authErrorMessage(err), 'error');
            }
        }

        // يجمّع أيام الحجز الواحد (نفس groupId) في عنصر واحد للعرض في قائمة الحجوزات القادمة
        function _groupUpcomingForList(list) {
            const map = new Map(), out = [];
            list.forEach(b => {
                const key = String(b.groupId || String(b.id).split('_d')[0]);
                let g = map.get(key);
                if (!g) { g = { first: b, startDate: b.startDate, endDate: b.endDate || b.startDate }; map.set(key, g); out.push(g); }
                else {
                    if (b.startDate < g.startDate) { g.startDate = b.startDate; g.first = b; }
                    const e = b.endDate || b.startDate;
                    if (e > g.endDate) g.endDate = e;
                    if (b.startDate > g.endDate) g.endDate = b.startDate;
                }
            });
            return out;
        }

        function toggleBookingsListModal() {
            const modal = document.getElementById('bookingsListModal');
            if (modal.classList.contains('hidden')) {
                const tbody = document.getElementById('allBookingsTableBody');
                const cardsBox = document.getElementById('allBookingsCards');
                const today = new Date().toISOString().split('T')[0];
                const sortedBookings = _groupUpcomingForList([...state.bookings]
                    .filter(b => b.startDate >= today)
                    .sort((a, b) => new Date(a.startDate) - new Date(b.startDate)))
                    .map(g => Object.assign({}, g.first, { startDate: g.startDate, endDate: g.endDate }));

                if (sortedBookings.length === 0) {
                    tbody.innerHTML = '<tr><td colspan="4" class="text-center py-16 text-slate-400 font-bold bg-white"><div class="flex flex-col items-center justify-center"><i data-lucide="calendar-x" class="w-12 h-12 mb-3 text-slate-300"></i>لا توجد حجوزات قادمة مسجلة في النظام</div></td></tr>';
                    if (cardsBox) cardsBox.innerHTML = '<div class="text-center py-16 text-slate-400 font-bold"><div class="flex flex-col items-center justify-center"><i data-lucide="calendar-x" class="w-12 h-12 mb-3 text-slate-300"></i>لا توجد حجوزات قادمة مسجلة في النظام</div></div>';
                } else {
                    // عرض الموبايل: كروت بدل الجدول
                    if (cardsBox) {
                        cardsBox.innerHTML = sortedBookings.map(b => {
                            const hall = findHall(b.hallId) || { name: 'غير معروف', color: 'bg-gray-100 text-gray-500' };
                            const fmt = d => d ? String(d).split('-').reverse().join('/') : '—';
                            return `
                                <div onclick="showDayDetails('${b.startDate}')" class="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm active:scale-[0.99] transition-transform cursor-pointer" style="border-right: 4px solid #A88A45;">
                                    <div class="flex items-start justify-between gap-2">
                                        <div class="font-black text-[#6E1418] text-sm leading-snug min-w-0 break-words">${escapeHtml(b.companyName)}</div>
                                        <span class="text-[11px] px-2.5 py-1 rounded-lg font-bold shrink-0 ${hall.color}">${hall.name}</span>
                                    </div>
                                    <div class="mt-3 grid grid-cols-2 gap-2">
                                        <div class="bg-slate-50 rounded-xl px-3 py-2">
                                            <div class="text-[10px] font-bold text-slate-400">من تاريخ</div>
                                            <div class="text-xs font-black text-slate-600 font-mono mt-0.5" dir="ltr" style="text-align:right;">${fmt(b.startDate)}</div>
                                        </div>
                                        <div class="bg-slate-50 rounded-xl px-3 py-2">
                                            <div class="text-[10px] font-bold text-slate-400">إلى تاريخ</div>
                                            <div class="text-xs font-black text-slate-600 font-mono mt-0.5" dir="ltr" style="text-align:right;">${fmt(b.endDate)}</div>
                                        </div>
                                    </div>
                                </div>`;
                        }).join('');
                    }
                    tbody.innerHTML = sortedBookings.map(b => {
                        const hall = findHall(b.hallId) || { name: 'غير معروف', color: 'bg-gray-100 text-gray-500' };
                        return `
                            <tr onclick="showDayDetails('${b.startDate}')" class="cursor-pointer hover:bg-slate-50 transition-all border-l-4 border-transparent hover:border-[#A88A45] bg-white group">
                                <td class="font-bold text-[#6E1418] group-hover:pl-2 transition-all">${escapeHtml(b.companyName)}</td>
                                <td><span class="text-xs px-3 py-1.5 rounded-lg font-bold ${hall.color}">${hall.name}</span></td>
                                <td class="text-slate-600 dir-ltr font-mono text-xs">${b.startDate}</td>
                                <td class="text-slate-600 dir-ltr font-mono text-xs">${b.endDate}</td>
                            </tr>
                        `;
                    }).join('');
                }
                modal.classList.remove('hidden');
                if(typeof lucide!=="undefined") refreshIcons('bookingsListModal');
            } else {
                modal.classList.add('hidden');
            }
        }

        // ─── Drag & Drop: Move a booking to another day ──────────────────
        let draggedBookingId = null;
        // ─── Undo/Redo لعمليات نقل الحجوزات (سحب وإفلات) ──────────────────
        let moveUndoStack = [];
        let moveRedoStack = [];
        const MOVE_HISTORY_LIMIT = 50;
        let monthSwitchTimer = null;
        let dragAutoScrollRAF = null;
        let dragPointerY = null;

        // يتابع مكان المؤشر أثناء السحب (dragover) ويشغّل حلقة التمرير التلقائي
        function handleGlobalDragAutoScroll(e) {
            if (!draggedBookingId) return;
            dragPointerY = e.clientY;
            startDragAutoScroll();
        }

        // بديل عبر اللمس لبعض متصفحات الموبايل التي قد ترسل touchmove أثناء السحب
        function handleGlobalTouchAutoScroll(e) {
            if (!draggedBookingId) return;
            const touch = e.touches && e.touches[0];
            if (!touch) return;
            dragPointerY = touch.clientY;
            startDragAutoScroll();
        }

        function startDragAutoScroll() {
            if (dragAutoScrollRAF) return;
            const EDGE = 90;   // منطقة الحساسية عند حافتي الشاشة (px)
            const MAX_SPEED = 16; // أقصى سرعة تمرير لكل إطار (px)
            const step = () => {
                if (!draggedBookingId || dragPointerY === null) {
                    dragAutoScrollRAF = null;
                    return;
                }
                const vh = window.innerHeight;
                if (dragPointerY < EDGE) {
                    const intensity = (EDGE - dragPointerY) / EDGE;
                    window.scrollBy(0, -Math.ceil(MAX_SPEED * intensity));
                } else if (dragPointerY > vh - EDGE) {
                    const intensity = (dragPointerY - (vh - EDGE)) / EDGE;
                    window.scrollBy(0, Math.ceil(MAX_SPEED * intensity));
                }
                dragAutoScrollRAF = requestAnimationFrame(step);
            };
            dragAutoScrollRAF = requestAnimationFrame(step);
        }

        function stopDragAutoScroll() {
            dragPointerY = null;
            if (dragAutoScrollRAF) {
                cancelAnimationFrame(dragAutoScrollRAF);
                dragAutoScrollRAF = null;
            }
        }

        function clearMonthSwitchTimer() {
            if (monthSwitchTimer) {
                clearTimeout(monthSwitchTimer);
                monthSwitchTimer = null;
            }
        }

        // اسحب الحجز فوق سهم الشهر السابق/التالي واستمر بضع لحظات للتنقل بين الشهور أثناء السحب
        function handleMonthNavDragOver(e, delta) {
            if (!draggedBookingId) return;
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
            if (monthSwitchTimer) return;
            if (e.currentTarget) e.currentTarget.classList.add('drag-over');
            monthSwitchTimer = setTimeout(() => {
                monthSwitchTimer = null;
                if (draggedBookingId) changeMonth(delta);
            }, 650);
        }

        function handleMonthNavDragLeave(e) {
            if (e.currentTarget) e.currentTarget.classList.remove('drag-over');
            clearMonthSwitchTimer();
        }

        function handleBookingDragStart(e, id) {
            const booking = state.bookings.find(b => b.id === id);
            const canDrag = _isTempDragId(id) ? _tempDragAllowed(id) : (booking && (state.currentUserEmail === ADMIN_EMAIL || booking.createdBy === state.currentUserEmail));
            if (!canDrag) {
                e.preventDefault();
                return;
            }
            draggedBookingId = id;
            e.stopPropagation();
            if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                try { e.dataTransfer.setData('text/plain', id); } catch (err) {}
            }
            if (e.currentTarget) e.currentTarget.classList.add('dragging');
        }

        function handleBookingDragEnd(e) {
            if (e.currentTarget) e.currentTarget.classList.remove('dragging');
            draggedBookingId = null;
            clearMonthSwitchTimer();
            stopDragAutoScroll();
            document.querySelectorAll('.day-cell.drag-over').forEach(el => el.classList.remove('drag-over'));
        }

        function handleDayDragOver(e) {
            if (!draggedBookingId) return;
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
            if (e.currentTarget) e.currentTarget.classList.add('drag-over');
        }

        function handleDayDragLeave(e) {
            if (e.currentTarget) e.currentTarget.classList.remove('drag-over');
        }

        function handleDayDrop(e, newDate) {
            e.preventDefault();
            e.stopPropagation();
            if (e.currentTarget) e.currentTarget.classList.remove('drag-over');
            clearMonthSwitchTimer();
            stopDragAutoScroll();
            const id = draggedBookingId || (e.dataTransfer ? e.dataTransfer.getData('text/plain') : null);
            draggedBookingId = null;
            if (!id) return;
            moveBookingToDate(id, newDate);
        }

        // ─── نقل حجز مؤقت بالسحب والإفلات ───────────────────────────────
        // بيغيّر اليوم المسحوب بس جوه dates في tempBookings/<id> (نفس منطق الحجز العادي متعدد الأيام: كل يوم بيتنقل لوحده).
        // مفيش أي لمس لـ bookings ولا logs ولا meta/updatedAt ولا سجل التراجع/الإعادة، ومفيش إشعار أندرويد.
        function _isTempDragId(id) { return typeof id === 'string' && id.indexOf('temp:') === 0; }
        function _parseTempDragId(token) {
            const s = String(token).slice(5);
            const i = s.lastIndexOf('@');
            return i < 0 ? null : { id: s.slice(0, i), date: s.slice(i + 1) };
        }
        function _tempDragAllowed(token) {
            const p = _parseTempDragId(token);
            const t = p && TEMP_BOOKINGS[p.id];
            return !!t && tempIsHeld(t) && canManageTemp(t);
        }
        function moveTempHoldToDate(token, newDate, _confirmed) {
            const p = _parseTempDragId(token);
            const t = p && TEMP_BOOKINGS[p.id];
            if (!t || !tempIsHeld(t)) return;
            if (!canManageTemp(t)) { showToast('عذراً، يمكنك نقل حجوزاتك المؤقتة الخاصة فقط.', 'error'); return; }
            const oldDate = p.date;
            const dates = tempDatesOf(t);
            if (dates.indexOf(oldDate) === -1 || oldDate === newDate) return;
            const isAdm = state.currentUserEmail === ADMIN_EMAIL;
            if (!isAdm && isPastDateStr(oldDate)) { showToast('عذراً، هذا حجز في يوم منصرم، ولا يمكن نقله إلا من قبل الأدمن.', 'error'); return; }
            if (isPastDateStr(newDate)) { showToast('لا يمكن نقل حجوزات إلى الأيام المنصرمة.', 'error'); return; }
            if (dates.indexOf(newDate) !== -1) { showToast('الحجز المؤقت موجود بالفعل في هذا اليوم.', 'error'); return; }
            const why = _tempDayClash(t.hallId, newDate, t.id);
            if (why) { showToast('عذراً، لا يمكن النقل إلى ' + newDate.split('-').reverse().join('/') + ' — ' + why + '.', 'error'); return; }
            const newDates = dates.filter(d => d !== oldDate).concat(newDate).sort();
            if (diffDaysDateStr(newDates[0], newDates[newDates.length - 1]) > TEMP_MAX_DAYS) { showToast('أقصى مدة للحجز المؤقت ' + TEMP_MAX_DAYS + ' يوم.', 'error'); return; }

            if (!_confirmed) {
                showMoveConfirmModal({ companyName: (t.company || '') + ' — حجز مؤقت', hallName: tempHallName(t), startDate: oldDate }, newDate,
                    () => moveTempHoldToDate(token, newDate, true));
                return;
            }
            db.ref('tempBookings/' + t.id).update({
                dates: newDates, updatedBy: state.currentUserEmail, updatedAt: new Date().toISOString()
            }).then(() => {
                showToast('تم نقل الحجز المؤقت - ' + (t.company || '') + ' - من ' + oldDate.split('-').reverse().join('/') + ' إلى ' + newDate.split('-').reverse().join('/'), 'success', newDate);
            }).catch(err => {
                showToast('تعذر نقل الحجز المؤقت: ' + (err && err.message || ''), 'error');
            });
        }

        // ─── نافذة تأكيد نقل الحجز ──────────────────────────────────────
        function showMoveConfirmModal(booking, newDate, onConfirm) {
            const old = document.getElementById('moveConfirmModal');
            if (old) old.remove();

            const fmt = d => d.split('-').reverse().join('/');
            const modal = document.createElement('div');
            modal.id = 'moveConfirmModal';
            modal.className = 'fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/60 backdrop-blur-md p-4';
            modal.innerHTML = `
                <div class="bg-white rounded-[2rem] p-8 max-w-sm w-full shadow-2xl animate-fade-in text-center">
                    <div class="w-20 h-20 bg-gradient-to-br from-slate-50 to-slate-100 rounded-[1.5rem] mx-auto mb-5 flex items-center justify-center border border-slate-200">
                        <i data-lucide="calendar-clock" class="w-10 h-10 text-[#6E1418]"></i>
                    </div>
                    <h3 class="text-xl font-black text-[#6E1418] mb-2">تأكيد نقل الحجز</h3>
                    <p class="text-sm text-slate-500 mb-2">هل تريد نقل حجز <b class="text-slate-800">${escapeHtml(booking.companyName || '')}</b>${booking.hallName ? ' (' + escapeHtml(booking.hallName) + ')' : ''}؟</p>
                    <p class="text-sm font-bold text-slate-700 mb-6" dir="ltr">${fmt(booking.startDate)} &rarr; ${fmt(newDate)}</p>
                    <div class="flex gap-3">
                        <button id="moveConfirmCancel" class="flex-1 bg-slate-50 hover:bg-slate-100 text-slate-600 font-bold py-3 rounded-xl border border-slate-200 transition-all">إلغاء</button>
                        <button id="moveConfirmOk" class="flex-1 bg-[#6E1418] hover:bg-[#5a1013] text-white font-bold py-3 rounded-xl shadow-lg shadow-[#6E1418]/30 transition-all">تأكيد النقل</button>
                    </div>
                </div>`;
            document.body.appendChild(modal);
            if (typeof lucide !== 'undefined') refreshIcons('moveConfirmModal');

            const close = () => { modal.remove(); document.removeEventListener('keydown', onKey); };
            const onKey = ev => { if (ev.key === 'Escape') close(); };
            document.addEventListener('keydown', onKey);
            modal.addEventListener('click', ev => { if (ev.target === modal) close(); });
            document.getElementById('moveConfirmCancel').onclick = close;
            document.getElementById('moveConfirmOk').onclick = () => { close(); onConfirm(); };
        }

        function moveBookingToDate(id, newDate, _skipHistory, _confirmed) {
            if (_isTempDragId(id)) { moveTempHoldToDate(id, newDate); return; }
            const booking = state.bookings.find(b => b.id === id);
            if (!booking) return;

            // صلاحية النقل: صاحب الحجز نفسه أو الأدمن فقط
            const canMove = state.currentUserEmail === ADMIN_EMAIL || booking.createdBy === state.currentUserEmail;
            if (!canMove) {
                showToast('عذراً، يمكنك نقل حجوزاتك الخاصة فقط.', 'error');
                return;
            }

            // الأيام المنصرمة: لا يمكن نقل حجز منها إلا للأدمن، ولا يمكن النقل إليها إطلاقاً
            if (state.currentUserEmail !== ADMIN_EMAIL && isPastDateStr(booking.startDate)) {
                showToast('عذراً، هذا حجز في يوم منصرم، ولا يمكن نقله إلا من قبل الأدمن.', 'error');
                return;
            }
            if (isPastDateStr(newDate)) {
                showToast('لا يمكن نقل حجوزات إلى الأيام المنصرمة.', 'error');
                return;
            }

            if (booking.startDate === newDate) return;

            // فحص التعارض في القاعة نفسها باليوم الجديد (تجاهل هذا اليوم فقط من الحجز)
            if (checkConflict(booking.hallId, newDate, booking.startTime, booking.endTime, booking.id, false)) {
                showToast('عذراً، يوجد حجز آخر في نفس التوقيت بتاريخ ' + newDate.split('-').reverse().join('/') + '.', 'error');
                return;
            }

            // رسالة تأكيد قبل النقل (للسحب والإفلات فقط، وليس للتراجع/الإعادة)
            if (!_skipHistory && !_confirmed) {
                showMoveConfirmModal(booking, newDate, () => moveBookingToDate(id, newDate, false, true));
                return;
            }

            const oldDate = booking.startDate;
            booking.startDate = newDate;
            booking._isDirty = true;

            if (!_skipHistory) {
                moveUndoStack.push({ id, oldDate, newDate });
                if (moveUndoStack.length > MOVE_HISTORY_LIMIT) moveUndoStack.shift();
                moveRedoStack = [];
            }

            // إبقاء نطاق العرض متزامناً مع أيام المجموعة الفعلية
            const groupId = booking.groupId || booking.id;
            const groupDays = state.bookings.filter(b => b.groupId === groupId || b.id === groupId);
            if (groupDays.length) {
                const sortedDates = groupDays.map(b => b.startDate).slice().sort();
                const newRange = sortedDates[0] + ' to ' + sortedDates[sortedDates.length - 1];
                groupDays.forEach(b => { b.originalRange = newRange; });
            }

            const fmtOld = oldDate.split('-').reverse().join('/');
            const fmtNew = newDate.split('-').reverse().join('/');
            const logMsg = 'تم نقل حجز - ' + booking.companyName + ' - من ' + fmtOld + ' إلى ' + fmtNew;

            // رسالة النقل والإشعار بعد تأكيد الحفظ على السيرفر (شوف _confirmServerOp)

            state.activityLogs.unshift({
                type:         'نقل',
                company:      booking.companyName,
                hallName:     booking.hallName || '',
                user:         state.currentUserEmail,
                date:         new Date().toLocaleDateString('ar-EG'),
                time:         new Date().toLocaleTimeString('ar-EG'),
                isoTimestamp: new Date().toISOString()
            });

            logEditedBookingToCloud([{ ...booking, startDate: oldDate }], [booking], 'نقل');

            saveLocal();
            _confirmServerOp(() => { const x = state.bookings.find(b => b.id === id); return !x ? null : !x._isDirty; }, logMsg, 'success', newDate, 'add', 'النقل');
            render();
        }

        function performUndo() {
            if (!moveUndoStack.length) return;
            const action = moveUndoStack[moveUndoStack.length - 1];
            const booking = state.bookings.find(b => b.id === action.id);
            if (!booking || booking.startDate !== action.newDate) {
                // الحجز اتغيّر أو اتحذف من وقتها، نلغي هذه العملية من السجل
                moveUndoStack.pop();
                render();
                return;
            }
            moveBookingToDate(action.id, action.oldDate, true);
            if (booking.startDate === action.oldDate) {
                moveUndoStack.pop();
                moveRedoStack.push(action);
            }
            render();
        }

        function performRedo() {
            if (!moveRedoStack.length) return;
            const action = moveRedoStack[moveRedoStack.length - 1];
            const booking = state.bookings.find(b => b.id === action.id);
            if (!booking || booking.startDate !== action.oldDate) {
                moveRedoStack.pop();
                render();
                return;
            }
            moveBookingToDate(action.id, action.newDate, true);
            if (booking.startDate === action.newDate) {
                moveRedoStack.pop();
                moveUndoStack.push(action);
            }
            render();
        }

        // منيوهات المناسبات الخاصة بتحجز القاعة اللي اتحددت ليها (حتى لو القاعة الأساسية للحجز قاعة تانية)
        function menuHallBlocks(hallId, date, startTime, endTime, ignoreId = null, ignoreGroup = false) {
            return state.bookings.some(b => {
                if (ignoreId) {
                    if (ignoreGroup && (b.groupId === ignoreId || b.id === ignoreId)) return false;
                    if (!ignoreGroup && b.id === ignoreId) return false;
                }
                if (b.eventType !== 'other' || !b.otherMenu || !Array.isArray(b.otherMenu.menus)) return false;
                if (b.hallId === hallId) return false; // القاعة الأساسية للحجز ده بتتفحص بالحجز نفسه
                return b.otherMenu.menus.some(m => m && m.hallId === hallId && m.date === date &&
                    (!m.time || !startTime || !endTime || (m.time >= startTime && m.time < endTime)));
            });
        }

        function checkConflict(hallId, date, startTime, endTime, ignoreId = null, ignoreGroup = false, ignoreTempId = state.confirmingTempId) {
            if (hallId === PHOTO_HALL_ID) return false; // فوتوسيشن: أكتر من حجز في نفس اليوم مسموح
            if (menuHallBlocks(hallId, date, startTime, endTime, ignoreId, ignoreGroup)) return true;
            if (tempHoldBlocks(hallId, date, ignoreTempId)) return true; // حجز مؤقت (طول اليوم) بيقفل القاعة
            return state.bookings.some(b => {
                if (ignoreId) {
                    if (ignoreGroup && (b.groupId === ignoreId || b.id === ignoreId)) return false;
                    if (!ignoreGroup && b.id === ignoreId) return false;
                }
                if (b.hallId !== hallId || b.startDate !== date) return false;
                const isFullDayNew = !startTime || !endTime;
                const isFullDayExisting = !b.startTime || !b.endTime;
                if (isFullDayNew || isFullDayExisting) return true;
                return (startTime < b.endTime && endTime > b.startTime);
            });
        }

        // ─── Touch-based Drag & Drop (Mobile long-press) ──────────────────
        // HTML5's native drag events don't work reliably via touch on mobile
        // browsers, so this reimplements the same "move booking to another
        // day" behavior using touchstart/touchmove/touchend + a long-press,
        // reusing moveBookingToDate() so the underlying logic stays identical.
        let touchDragId = null;
        let touchDragTimer = null;
        let touchDragActive = false;
        let touchStartX = 0, touchStartY = 0;
        let touchGhostEl = null;
        let touchCurrentDayCell = null;
        let touchSourceEl = null;
        let touchEdgeTimer = null, touchEdgeDelta = 0, touchLastX = 0, touchLastY = 0;

        // أثناء سحب حجز: الوقوف عند حافة الشاشة يمين/شمال يقلّب الشهر (شمال = التالي، يمين = السابق، زي الأسهم)
        function clearTouchEdge() {
            if (touchEdgeTimer) { clearTimeout(touchEdgeTimer); touchEdgeTimer = null; }
            touchEdgeDelta = 0;
            document.documentElement.classList.remove('touch-edge-left', 'touch-edge-right');
        }

        function updateTouchEdgeZone(x) {
            const EDGE = 44;
            const delta = x <= EDGE ? 1 : (x >= window.innerWidth - EDGE ? -1 : 0);
            if (delta === touchEdgeDelta) return;
            clearTouchEdge();
            if (!delta) return;
            touchEdgeDelta = delta;
            document.documentElement.classList.add(delta === 1 ? 'touch-edge-left' : 'touch-edge-right');
            const tick = () => {
                if (!touchDragActive || !touchEdgeDelta) return;
                changeMonth(touchEdgeDelta);
                // الكاليندر اتبنى من جديد: أعد تحديد اليوم اللي تحت الإصبع عشان الإفلات ميروحش لخلية قديمة
                const el = document.elementFromPoint(touchLastX, touchLastY);
                const cell = el ? el.closest('.day-cell[data-date]') : null;
                touchCurrentDayCell = cell;
                if (cell) cell.classList.add('drag-over');
                touchEdgeTimer = setTimeout(tick, 900);
            };
            touchEdgeTimer = setTimeout(tick, 600);
        }

        const TOUCH_LONG_PRESS_MS = 1000;
        const TOUCH_MOVE_TOLERANCE = 10;

        function clearTouchDragTimer() {
            if (touchDragTimer) {
                clearTimeout(touchDragTimer);
                touchDragTimer = null;
            }
        }

        function handleBookingTouchStart(e, id) {
            const booking = state.bookings.find(b => b.id === id);
            const canDrag = _isTempDragId(id) ? _tempDragAllowed(id) : (booking && (state.currentUserEmail === ADMIN_EMAIL || booking.createdBy === state.currentUserEmail));
            if (!canDrag) return;

            const touch = e.touches[0];
            if (!touch) return;

            touchStartX = touch.clientX;
            touchStartY = touch.clientY;
            touchDragId = id;
            touchDragActive = false;
            touchSourceEl = e.currentTarget;
            clearTouchDragTimer();

            // نلغي قدرة العنصر على بدء سحب HTML5 الأصلي أثناء اللمس، لأن
            // كروم/إيدج على أندرويد بيحاولوا ياخدوا التحكم في اللمسة الطويلة
            // لأنفسهم (سحب أصلي/تحديد) ده بيلغي لمساتنا فجأة (touchcancel)
            // وبيرجّع العنصر مكانه. بنرجّع draggable=true تاني بعد ما اللمس يخلص
            // عشان السحب بالماوس على الديسكتوب يفضل شغال زي ما هو.
            touchSourceEl.setAttribute('draggable', 'false');

            touchDragTimer = setTimeout(() => {
                touchDragTimer = null;
                startTouchDrag(touch.clientX, touch.clientY);
            }, TOUCH_LONG_PRESS_MS);
        }

        function startTouchDrag(x, y) {
            if (!touchDragId || !touchSourceEl) return;
            touchDragActive = true;
            touchSourceEl.classList.add('dragging');

            if (navigator.vibrate) { try { navigator.vibrate(15); } catch (err) {} }

            touchGhostEl = touchSourceEl.cloneNode(true);
            touchGhostEl.classList.add('touch-drag-ghost');
            touchGhostEl.style.width = touchSourceEl.offsetWidth + 'px';
            document.body.appendChild(touchGhostEl);
            positionTouchGhost(x, y);
        }

        function positionTouchGhost(x, y) {
            if (!touchGhostEl) return;
            touchGhostEl.style.left = x + 'px';
            touchGhostEl.style.top = y + 'px';
        }

        function restoreTouchDraggable() {
            if (touchSourceEl) touchSourceEl.setAttribute('draggable', 'true');
        }

        function handleBookingTouchMove(e) {
            if (!touchDragId) return;
            const touch = e.touches[0];
            if (!touch) return;

            if (!touchDragActive) {
                // لسه مستنيين الضغطة المطولة تكتمل - لو المستخدم حرّك إصبعه
                // بشكل واضح، يبقى غالبًا بيعمل سكرول عادي، فنلغي محاولة السحب
                const dx = Math.abs(touch.clientX - touchStartX);
                const dy = Math.abs(touch.clientY - touchStartY);
                if (dx > TOUCH_MOVE_TOLERANCE || dy > TOUCH_MOVE_TOLERANCE) {
                    clearTouchDragTimer();
                    restoreTouchDraggable();
                    touchDragId = null;
                    touchSourceEl = null;
                }
                return;
            }

            // وضع السحب الفعلي: امنع سكرول الصفحة الافتراضي وحرّك العنصر الوهمي
            e.preventDefault();
            positionTouchGhost(touch.clientX, touch.clientY);
            dragPointerY = touch.clientY;
            touchLastX = touch.clientX;
            touchLastY = touch.clientY;
            updateTouchEdgeZone(touch.clientX);
            startDragAutoScroll();

            const elUnder = document.elementFromPoint(touch.clientX, touch.clientY);
            const dayCell = elUnder ? elUnder.closest('.day-cell[data-date]') : null;
            const navBtn = elUnder ? elUnder.closest('[data-month-nav]') : null;

            if (navBtn) {
                if (touchCurrentDayCell) { touchCurrentDayCell.classList.remove('drag-over'); touchCurrentDayCell = null; }
                if (!navBtn.classList.contains('drag-over')) {
                    document.querySelectorAll('[data-month-nav].drag-over').forEach(b => b.classList.remove('drag-over'));
                    navBtn.classList.add('drag-over');
                }
                if (!monthSwitchTimer) {
                    const delta = parseInt(navBtn.getAttribute('data-month-nav'), 10);
                    monthSwitchTimer = setTimeout(() => {
                        monthSwitchTimer = null;
                        if (touchDragActive) changeMonth(delta);
                    }, 650);
                }
                return;
            }

            document.querySelectorAll('[data-month-nav].drag-over').forEach(b => b.classList.remove('drag-over'));
            clearMonthSwitchTimer();

            if (dayCell !== touchCurrentDayCell) {
                if (touchCurrentDayCell) touchCurrentDayCell.classList.remove('drag-over');
                touchCurrentDayCell = dayCell;
                if (touchCurrentDayCell) touchCurrentDayCell.classList.add('drag-over');
            }
        }

        function cleanupTouchDrag() {
            clearTouchEdge();
            if (touchGhostEl) { touchGhostEl.remove(); touchGhostEl = null; }
            restoreTouchDraggable();
            document.querySelectorAll('.booking-tag.dragging, .agenda-item.dragging').forEach(elx => elx.classList.remove('dragging'));
            if (touchCurrentDayCell) touchCurrentDayCell.classList.remove('drag-over');
            touchCurrentDayCell = null;
            document.querySelectorAll('[data-month-nav].drag-over').forEach(b => b.classList.remove('drag-over'));
            clearMonthSwitchTimer();
            touchDragActive = false;
            touchDragId = null;
            touchSourceEl = null;
            stopDragAutoScroll();
        }

        function handleBookingTouchEnd(e) {
            clearTouchDragTimer();

            if (!touchDragActive) {
                restoreTouchDraggable();
                touchDragId = null;
                touchSourceEl = null;
                return;
            }

            const id = touchDragId;
            const dayCell = touchCurrentDayCell;
            cleanupTouchDrag();

            if (dayCell && id) {
                const newDate = dayCell.getAttribute('data-date');
                if (newDate) moveBookingToDate(id, newDate);
            }

            // امنع الـ "click" الوهمي اللي بيولّده المتصفح بعد اللمس، عشان
            // منفتحش تفاصيل اليوم بالغلط بعد إتمام عملية السحب
            e.preventDefault();
        }

        function handleBookingTouchCancel() {
            clearTouchDragTimer();
            cleanupTouchDrag();
        }

        // ═══════════════════ نسخ حجز إلى تاريخ آخر ═══════════════════
        function addDaysToDateStr(dateStr, n) {
            const d = new Date(dateStr + 'T00:00:00Z');
            d.setUTCDate(d.getUTCDate() + n);
            return d.toISOString().split('T')[0];
        }

        function diffDaysDateStr(a, b) {
            return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
        }

        // النطاق الكامل للحجز (من أول يوم لآخر يوم) بنفس منطق شاشة التعديل
        function getBookingGroupRange(booking) {
            let startDate = booking.startDate, endDate = booking.endDate || booking.startDate;
            if (booking.originalRange && booking.originalRange.includes(' to ')) {
                const p = booking.originalRange.split(' to ');
                startDate = p[0]; endDate = p[1];
            } else {
                const gKey = booking.groupId || booking.id.toString().split('_d')[0];
                const days = state.bookings
                    .filter(x => x.groupId === gKey || x.id === gKey)
                    .map(x => x.startDate).sort();
                if (days.length > 0) { startDate = days[0]; endDate = days[days.length - 1]; }
            }
            return { startDate, endDate };
        }

        // الدفعات المستلمة خاصة بالحجز الأصلي — لا تُنسخ
        function copyWeddingForNewBooking(w) {
            if (!w) return null;
            const c = JSON.parse(JSON.stringify(w));
            c.payments = [];
            return c;
        }

        // تواريخ المنيوهات تُزاح بنفس عدد الأيام الذي أُزيح به الحجز
        function copyOtherMenuForNewBooking(om, offsetDays) {
            if (!om) return null;
            const c = JSON.parse(JSON.stringify(om));
            c.payments = [];
            (c.menus || []).forEach(m => { if (m.date) m.date = addDaysToDateStr(m.date, offsetDays); });
            return c;
        }

        function copyBooking(id) {
            if (isGuest()) return;
            const booking = state.bookings.find(b => b.id === id);
            if (!booking) return;
            const isAdmin = state.currentUserEmail === ADMIN_EMAIL;
            if (!isAdmin && state.currentUserEmail !== booking.createdBy) {
                alert('عذراً، يمكنك نسخ حجوزاتك الخاصة فقط.');
                return;
            }
            if (!isAdmin && booking.eventType && booking.eventType !== 'normal') {
                alert('نسخ حجوزات الأفراح والمناسبات الخاصة متاح للأدمن فقط.');
                return;
            }
            copyBooking._srcId = id;
            const range = getBookingGroupRange(booking);
            const fmt = d => d ? d.split('-').reverse().join('/') : '';
            const days = diffDaysDateStr(range.startDate, range.endDate) + 1;
            const hall = findHall(booking.hallId);
            document.getElementById('copyBookingSummary').innerHTML =
                'الحجز الأصلي: <strong class="text-[#6E1418]">' + escapeHtml(booking.companyName || '') + '</strong>' +
                (hall ? '<br>القاعة: <strong>' + escapeHtml(hall.name) + '</strong>' : '') +
                '<br>من <strong>' + fmt(range.startDate) + '</strong> إلى <strong>' + fmt(range.endDate) + '</strong>' +
                (days > 1 ? ' (' + days + ' أيام)' : '');
            document.getElementById('copyBookingNewStart').value = '';
            const prev = document.getElementById('copyBookingRangePreview');
            prev.classList.add('hidden'); prev.textContent = '';
            document.getElementById('copyBookingModal').classList.remove('hidden');
            if (typeof lucide !== "undefined") refreshIcons('copyBookingModal');
        }

        function onCopyBookingDateChange() {
            const booking = state.bookings.find(b => b.id === copyBooking._srcId);
            const val = document.getElementById('copyBookingNewStart').value;
            const prev = document.getElementById('copyBookingRangePreview');
            if (!booking || !val) { prev.classList.add('hidden'); prev.textContent = ''; return; }
            const range = getBookingGroupRange(booking);
            const span = diffDaysDateStr(range.startDate, range.endDate);
            const newEnd = addDaysToDateStr(val, span);
            const fmt = d => d.split('-').reverse().join('/');
            prev.textContent = span > 0
                ? 'الحجز الجديد: من ' + fmt(val) + ' إلى ' + fmt(newEnd) + ' (' + (span + 1) + ' أيام)'
                : 'الحجز الجديد: ' + fmt(val);
            prev.classList.remove('hidden');
        }

        function closeCopyBookingModal() {
            document.getElementById('copyBookingModal').classList.add('hidden');
        }

        function confirmCopyBooking() {
            const booking = state.bookings.find(b => b.id === copyBooking._srcId);
            if (!booking) { closeCopyBookingModal(); return; }
            const newStart = document.getElementById('copyBookingNewStart').value;
            if (!newStart) { showToast('اختر تاريخ بداية الحجز الجديد', 'error'); return; }
            if (state.currentUserEmail !== ADMIN_EMAIL && isPastDateStr(newStart)) {
                alert('عذراً، لا يمكنك إضافة حجز في يوم منصرم. هذه الصلاحية للأدمن فقط.');
                return;
            }
            closeCopyBookingModal();
            closeDetailsModal();
            // تُفتح شاشة الحجز معبّأة بكل التفاصيل وبالتواريخ الجديدة — ويُحفظ كحجز جديد بعد المراجعة (مع فحص التعارض المعتاد)
            openGlobalBookingForEdit(booking.id, booking.groupId || booking.id, { newStart: newStart });
        }

        function editBooking(id) {
            const booking = state.bookings.find(b => b.id === id);
            if (!booking) return;

            if (state.currentUserEmail !== ADMIN_EMAIL && state.currentUserEmail !== booking.createdBy) {
                alert("عذراً، ليس لديك صلاحية تعديل هذا الحجز.");
                return;
            }

            if (state.currentUserEmail !== ADMIN_EMAIL && isPastDateStr(booking.startDate)) {
                alert("عذراً، هذا حجز في يوم منصرم، ولا يمكن تعديله إلا من قبل الأدمن.");
                return;
            }

            closeDetailsModal();
            const groupId = booking.groupId || id;
            openGlobalBookingForEdit(id, groupId);
        }

        function deleteBooking(id) {
            const booking = state.bookings.find(b => b.id === id);
            if (!booking) return;

            if (state.currentUserEmail !== ADMIN_EMAIL && state.currentUserEmail !== booking.createdBy) {
                alert("عذراً، ليس لديك صلاحية حذف هذا الحجز.");
                return;
            }

            if (state.currentUserEmail !== ADMIN_EMAIL && isPastDateStr(booking.startDate)) {
                alert("عذراً، هذا حجز في يوم منصرم، ولا يمكن حذفه إلا من قبل الأدمن.");
                return;
            }

            const groupId = booking.groupId || id;
            const groupDays = state.bookings.filter(b => b.groupId === groupId || b.id === groupId);
            const hasMultipleDays = groupDays.length > 1;
            const fmtDate = d => d ? d.split('-').reverse().join('/') : '';

            const modal = document.getElementById('deleteConfirmModal');
            const msgEl = document.getElementById('deleteConfirmMessage');
            const btnsEl = document.getElementById('deleteConfirmButtons');

            if (hasMultipleDays) {
                msgEl.innerHTML =
                    'هذا الحجز <strong class="text-[#6E1418]">' + booking.companyName + '</strong> يشمل <strong>' + groupDays.length + ' أيام</strong>.<br>' +
                    'ماذا تريد أن تحذف؟';

                btnsEl.innerHTML = `
                    <button onclick="confirmDeleteOneDay('${id}')" class="w-full py-3.5 text-sm font-black text-orange-700 bg-orange-50 border border-orange-200 rounded-xl hover:bg-orange-600 hover:text-white hover:border-orange-600 transition-all flex items-center justify-center gap-2 shadow-sm">
                        <i data-lucide="calendar-x" class="w-5 h-5"></i>
                        حذف هذا اليوم فقط (${fmtDate(booking.startDate)})
                    </button>
                    <button onclick="confirmDeleteAllDays('${id}', '${groupId}')" class="w-full py-3.5 text-sm font-black text-red-700 bg-red-50 border border-red-200 rounded-xl hover:bg-red-600 hover:text-white hover:border-red-600 transition-all flex items-center justify-center gap-2 shadow-sm">
                        <i data-lucide="trash-2" class="w-5 h-5"></i>
                        حذف الحجز بالكامل (${groupDays.length} أيام)
                    </button>
                `;
            } else {
                msgEl.innerHTML =
                    'هل أنت متأكد من حذف حجز <strong class="text-[#6E1418]">' + booking.companyName + '</strong> بتاريخ <strong>' + fmtDate(booking.startDate) + '</strong>؟';

                btnsEl.innerHTML = `
                    <button onclick="confirmDeleteOneDay('${id}')" class="w-full py-3.5 text-sm font-black text-red-700 bg-red-50 border border-red-200 rounded-xl hover:bg-red-600 hover:text-white hover:border-red-600 transition-all flex items-center justify-center gap-2 shadow-sm">
                        <i data-lucide="trash-2" class="w-5 h-5"></i>
                        نعم، احذف هذا الحجز
                    </button>
                `;
            }

            modal.classList.remove('hidden');
            if (typeof lucide !== "undefined") refreshIcons('deleteConfirmModal');
        }

        function closeDeleteConfirmModal() {
            document.getElementById('deleteConfirmModal').classList.add('hidden');
        }

        function confirmDeleteOneDay(id) {
            closeDeleteConfirmModal();
            const booking = state.bookings.find(b => b.id === id);
            if (!booking) return;

            state.pendingDeletions.push(id);
            state.bookings = state.bookings.filter(b => b.id !== id);
            removeAdminNoteIfOrphan(booking); // لو ده كان آخر يوم في الحجز تتحذف ملاحظته

            // تسجيل الحجز المحذوف على جوجل شيت منفصل
            logDeletedBookingToCloud(booking, 'يوم واحد');

            const _fmtDel = booking.startDate ? booking.startDate.split('-').reverse().join('/') : '';
            const logMsg = 'تم حذف يوم من حجز - ' + booking.companyName + ' - بتاريخ ' + _fmtDel;

            // رسالة الحذف والإشعار بعد تأكيد الحذف على السيرفر (شوف _confirmServerOp)

            state.activityLogs.unshift({
                type:         'حذف',
                company:      booking.companyName,
                hallName:     (findHall(booking.hallId) || {}).name || booking.hallName || '',
                user:         state.currentUserEmail,
                bookingId:    booking.id || '',
                startDate:    booking.startDate || '',
                date:         new Date().toLocaleDateString('ar-EG'),
                time:         new Date().toLocaleTimeString('ar-EG'),
                isoTimestamp: new Date().toISOString()
            });

            saveLocal();
            _confirmServerOp(() => !state.pendingDeletions.includes(id), logMsg, 'error', null, 'delete', 'الحذف');
            render();

            const detailsModal = document.getElementById('detailsModal');
            if (!detailsModal.classList.contains('hidden')) {
                const dateTitle = document.getElementById('modalDateTitle').dataset.date;
                const remaining = state.bookings.filter(b => b.startDate === dateTitle && (state.view === 'dashboard' || b.hallId === state.selectedHall?.id));
                if (remaining.length === 0) {
                    closeDetailsModal();
                } else {
                    refreshDayDetails(dateTitle);
                }
            }
        }

        function confirmDeleteAllDays(id, groupId) {
            closeDeleteConfirmModal();
            const booking = state.bookings.find(b => b.id === id);
            if (!booking) return;

            const groupDays = state.bookings.filter(b => b.groupId === groupId || b.id === groupId);
            const toDeleteIds = groupDays.map(b => b.id);
            toDeleteIds.forEach(did => state.pendingDeletions.push(did));
            state.bookings = state.bookings.filter(b => b.groupId !== groupId && b.id !== groupId);
            removeAdminNoteIfOrphan(booking);

            // تسجيل كل يوم من الحجز المحذوف بالكامل على جوجل شيت منفصل
            groupDays.forEach(gb => logDeletedBookingToCloud(gb, 'الحجز بالكامل'));

            const _fmtDel = booking.startDate ? booking.startDate.split('-').reverse().join('/') : '';
            const logMsg = 'تم إلغاء الحجز بالكامل - ' + booking.companyName + ' - بتاريخ ' + _fmtDel;

            // رسالة الإلغاء والإشعار بعد تأكيد الحذف على السيرفر (شوف _confirmServerOp)

            state.activityLogs.unshift({
                type:         'حذف',
                company:      booking.companyName,
                hallName:     (findHall(booking.hallId) || {}).name || booking.hallName || '',
                user:         state.currentUserEmail,
                bookingId:    booking.id || '',
                startDate:    booking.startDate || '',
                date:         new Date().toLocaleDateString('ar-EG'),
                time:         new Date().toLocaleTimeString('ar-EG'),
                isoTimestamp: new Date().toISOString()
            });

            saveLocal();
            _confirmServerOp(() => !toDeleteIds.some(did => state.pendingDeletions.includes(did)), logMsg, 'error', null, 'delete', 'الحذف');
            render();

            const detailsModal = document.getElementById('detailsModal');
            if (!detailsModal.classList.contains('hidden')) {
                const dateTitle = document.getElementById('modalDateTitle').dataset.date;
                const remaining = state.bookings.filter(b => b.startDate === dateTitle && (state.view === 'dashboard' || b.hallId === state.selectedHall?.id));
                if (remaining.length === 0) {
                    closeDetailsModal();
                } else {
                    refreshDayDetails(dateTitle);
                }
            }
        }

        // ─── نافذة اليوم: قائمة كروت الحجوزات ← تفاصيل الحجز ─────────────────
        // فتح جديد (ضغط على يوم / إشعار / قائمة الحجوزات)
        function showDayDetails(dateStr, bookingId) {
            // يوم فيه حجوزات مؤقتة بس (من غير حجوزات فعلية): نفتح قائمة الحجوزات المؤقتة
            if (!bookingId && _tempOnlyDay(dateStr)) { openTempModal({ date: dateStr }); return; }
            renderDayDetails(dateStr, { bookingId: bookingId || null, fresh: true });
        }
        // تحديث بعد تعديل/حذف/مزامنة — يحافظ على الشاشة الحالية بدون إعادة الحركات
        function refreshDayDetails(dateStr) {
            renderDayDetails(dateStr, { fresh: false, animate: false });
        }
        function openBookingFromDay(id) {
            const d = document.getElementById('modalDateTitle').dataset.date;
            if (d) renderDayDetails(d, { bookingId: id, fresh: true, dir: 'forward' });
        }
        function backToDayList() {
            const d = document.getElementById('modalDateTitle').dataset.date;
            if (d) renderDayDetails(d, { fresh: true, dir: 'back', forceList: true });
        }
        function closeDetailsModalAnimated() {
            const modal = document.getElementById('detailsModal');
            if (modal.classList.contains('hidden')) return;
            modal.classList.add('is-closing');
            clearTimeout(window._dayCloseTimer);
            window._dayCloseTimer = setTimeout(() => {
                modal.classList.remove('is-closing');
                closeDetailsModal();
            }, 190);
        }

        function renderDayDetails(dateStr, opts) {
            opts = opts || {};
            let bookings = state.bookings.filter(b => b.startDate === dateStr);
            if (state.view !== 'dashboard' && state.selectedHall) {
                bookings = bookings.filter(b => b.hallId === state.selectedHall.id);
            }
            if (bookings.length === 0) return;
            // نفس ترتيب الكاليندر: يوم كامل أولًا ثم حسب وقت البداية
            bookings = bookings.slice().sort((a, b) => {
                if (!a.startTime) return -1;
                if (!b.startTime) return 1;
                return a.startTime.localeCompare(b.startTime);
            });
            const allBookings = bookings;

            const modal = document.getElementById('detailsModal');
            const content = document.getElementById('modalContent');
            const title = document.getElementById('modalDateTitle');
            const hallTitle = document.getElementById('modalHallTitle');

            // تحديد الوضع: قائمة أم تفاصيل
            let targetId = opts.forceList ? null : (opts.bookingId || null);
            if (!opts.fresh && !targetId && modal.dataset.mode === 'detail') targetId = modal.dataset.bookingId || null;
            if (targetId && !allBookings.some(b => String(b.id) === String(targetId))) targetId = null;
            if (!targetId && allBookings.length === 1) targetId = allBookings[0].id; // حجز واحد → تفاصيل مباشرة
            const mode = targetId ? 'detail' : 'list';
            const wasOpen = !modal.classList.contains('hidden');
            const animate = opts.animate !== false;
            clearTimeout(window._dayCloseTimer);
            modal.classList.remove('is-closing');
            modal.dataset.mode = mode;
            modal.dataset.bookingId = targetId ? String(targetId) : '';
            if (mode === 'detail') {
                bookings = allBookings.filter(b => String(b.id) === String(targetId));
            }

            // Format date for display
            const displayDateOptions = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
            const prettyDate = new Date(dateStr).toLocaleDateString('ar-EG', displayDateOptions);

            title.innerText = prettyDate;
            title.dataset.date = dateStr;
            const _hallLabel = state.view === 'dashboard' ? 'سجل حجوزات اليوم لجميع القاعات' : state.selectedHall.name;
            hallTitle.innerText = mode === 'list'
                ? (allBookings.length === 2 ? 'حجزان في هذا اليوم' : allBookings.length + ' حجوزات في هذا اليوم') + ' — اختر حجزًا لعرض تفاصيله'
                : _hallLabel;

            // إضافة زر حجز جديد في رأس نافذة التفاصيل
            const actionsEl = document.getElementById('detailsModalActions');
            if (actionsEl) {
                const fullDayBookedHallIds = state.bookings
                    .filter(b => b.startDate === dateStr && (!b.startTime || !b.endTime))
                    .map(b => b.hallId)
                    .concat(tempHoldsOn(dateStr).map(t => t.hallId));
                const availableCount = HALLS.filter(h => !fullDayBookedHallIds.includes(h.id)).length;
                actionsEl.innerHTML = (availableCount > 0 && !isGuest() && (state.currentUserEmail === ADMIN_EMAIL || !isPastDateStr(dateStr))) ? `
                    <button onclick="openNewBookingForDate('${dateStr}')"
                        class="flex items-center gap-1.5 bg-white/10 hover:bg-[#A88A45]/30 border border-white/20 rounded-lg px-2.5 py-1 text-xs font-bold transition-all duration-200"
                        title="إضافة حجز جديد لهذا اليوم">
                        <i data-lucide="calendar-plus" class="w-3.5 h-3.5 text-[#A88A45]"></i>
                        <span class="hidden sm:inline text-white">حجز جديد</span>
                    </button>
                ` : '';
            }

            if (actionsEl && state.view === 'dashboard' && !isGuest() && (state.currentUserEmail === ADMIN_EMAIL || !isPastDateStr(dateStr))) {
                actionsEl.insertAdjacentHTML('beforeend', `
                    <button onclick="openPhotoshootModal({date:'${dateStr}'})"
                        class="flex items-center gap-1.5 bg-white/10 hover:bg-pink-400/30 border border-white/20 rounded-lg px-2.5 py-1 text-xs font-bold transition-all duration-200"
                        title="إضافة حجز فوتوسيشن لهذا اليوم">
                        <span>📷</span><span class="hidden sm:inline text-white">فوتوسيشن</span>
                    </button>`);
            }

            // زر "حجز مؤقت" في رأس نافذة التفاصيل
            if (actionsEl && !isGuest() && (state.currentUserEmail === ADMIN_EMAIL || !isPastDateStr(dateStr))) {
                const _thHall = (state.view !== 'dashboard' && state.selectedHall) ? `,hallId:'${state.selectedHall.id}'` : '';
                actionsEl.insertAdjacentHTML('beforeend', `
                    <button onclick="openTempHoldEditor({date:'${dateStr}'${_thHall}})"
                        class="flex items-center gap-1.5 bg-white/10 hover:bg-amber-400/30 border border-white/20 rounded-lg px-2.5 py-1 text-xs font-bold transition-all duration-200"
                        title="حجز مؤقت لهذا اليوم">
                        <span>⏳</span><span class="hidden sm:inline text-white">حجز مؤقت</span>
                    </button>`);
            }

            // Remove any leftover attachment dropdowns from a previous render
            // before wiping the list (they live under <body>, not under
            // #modalContent, since toggleAttachmentDropdown() reparents them).
            cleanupAttachmentDropdowns();

            const renderFullCard = (b) => {
                const hall = findHall(b.hallId) || { name: b.hallId || 'غير معروف', color: 'bg-gray-100 text-gray-500', border: 'border-gray-200' };
                const isOwner = b.createdBy === state.currentUserEmail;
                const isAdmin = state.currentUserEmail === ADMIN_EMAIL;
                const canControl = isAdmin || (isOwner && !isPastDateStr(b.startDate));
                // النسخ: الأدمن دائمًا، وصاحب الحجز للحجوزات العادية فقط (حتى لو الحجز الأصلي في يوم منصرم — النسخ لتاريخ جديد)
                const canCopy = isAdmin || (isOwner && (!b.eventType || b.eventType === 'normal'));

                if (b.detailsHidden && !isAdmin) {
                    return `
                        <div class="bg-white border border-slate-200 rounded-2xl p-5 mb-5 shadow-sm border-r-4 ${hall.border} flex items-center justify-between gap-3 flex-wrap">
                            <div class="flex items-center gap-2 flex-wrap">
                                <span class="text-xs font-black px-3 py-1 rounded-lg ${hall.color}">${hall.name}</span>
                                <h4 class="font-black text-lg text-[#6E1418]">${escapeHtml(b.companyName)}</h4>
                            </div>
                            <div class="flex items-center gap-1.5 text-[11px] font-bold text-slate-400 bg-slate-50 px-2.5 py-1 rounded-lg shrink-0">
                                <i data-lucide="eye-off" class="w-3 h-3"></i> باقي التفاصيل مخفية
                            </div>
                        </div>
                    `;
                }

                return `
                    <div class="bg-white border border-slate-200 rounded-2xl p-5 mb-5 shadow-sm border-r-4 ${hall.border} relative overflow-hidden group hover:shadow-lg transition-all duration-300 transform hover:-translate-y-1">
                        <div class="flex justify-between items-start">
                            <div class="w-full">
                                <div class="flex items-center justify-between mb-2 w-full">
                                    <div class="flex items-center gap-2">
                                        <span class="text-xs font-black px-3 py-1 rounded-lg ${hall.color}">${hall.name}</span>

                                        ${isOwner ? '<span class="text-xs font-bold px-3 py-1 rounded-lg bg-[#A88A45]/20 text-[#8f753a] flex items-center gap-1"><i data-lucide="user-check" class="w-3 h-3"></i> حجزي</span>' : ''}

                                    </div>
                                    ${isAdmin ? `
                                        <button onclick="toggleBookingDetailsVisibility('${b.id}')" class="shrink-0 flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border transition-all ${b.detailsHidden ? 'text-white bg-[#6E1418] border-[#6E1418] hover:bg-[#5a1013]' : 'text-slate-500 bg-white border-slate-200 hover:text-[#6E1418] hover:border-[#6E1418]/30'}" title="${b.detailsHidden ? 'إظهار تفاصيل هذا الحجز لباقي المستخدمين' : 'إخفاء تفاصيل هذا الحجز عن باقي المستخدمين'}">
                                            <i data-lucide="${b.detailsHidden ? 'eye-off' : 'eye'}" class="w-3.5 h-3.5"></i>
                                            <span class="hidden sm:inline">${b.detailsHidden ? 'إظهار التفاصيل' : 'إخفاء التفاصيل'}</span>
                                        </button>
                                    ` : ''}
                                </div>
                                <h4 class="font-black text-xl text-[#6E1418] mt-3 mb-4">${escapeHtml(b.companyName)}</h4>
                                <div class="grid grid-cols-2 gap-3 text-sm text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-100">
                                    <div class="flex items-center gap-2"><div class="w-6 h-6 rounded bg-white shadow-sm flex items-center justify-center shrink-0"><i data-lucide="clock" class="w-3.5 h-3.5 text-[#A88A45]"></i></div> <span class="font-bold">${b.eventType === 'photoshoot' ? (b.photoshoot && b.photoshoot.sub === 'prep' ? '📷 غرفة تجهيز' + (b.photoshoot.room ? ' - غرفة ' + escapeHtml(b.photoshoot.room) : '') : '📷 فوتوسيشن') : (b.startTime || 'يوم كامل') + ' - ' + (b.endTime || 'يوم كامل')}</span></div>
                                    <div class="flex items-center gap-2"><div class="w-6 h-6 rounded bg-white shadow-sm flex items-center justify-center shrink-0"><i data-lucide="user" class="w-3.5 h-3.5 text-[#A88A45]"></i></div> <span class="font-medium truncate">${escapeHtml(_empName(b)) || 'غير محدد'}</span></div>
                                    <div class="flex flex-wrap items-center gap-x-4 gap-y-1.5 col-span-2">${splitPhones(b.phone).length ? splitPhones(b.phone).map(p => `<span class="inline-flex items-center gap-2"><a href="tel:${escapeHtml(p)}" class="flex items-center gap-2 group" title="اتصال بـ ${escapeHtml(p)}"><div class="w-6 h-6 rounded bg-white shadow-sm flex items-center justify-center shrink-0 group-hover:bg-green-50 group-active:bg-green-100 transition-colors"><i data-lucide="phone" class="w-3.5 h-3.5 text-[#A88A45] group-hover:text-green-600 transition-colors"></i></div><span class="font-medium font-mono dir-ltr group-hover:text-green-600 transition-colors underline-offset-2 group-hover:underline">${escapeHtml(p)}</span></a><a href="${getWhatsAppLink(p)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" class="flex items-center justify-center shrink-0 group/wa" title="واتساب ${escapeHtml(p)}"><div class="w-6 h-6 rounded bg-white shadow-sm flex items-center justify-center shrink-0 group-hover/wa:bg-green-50 group-active/wa:bg-green-100 transition-colors"><svg viewBox="0 0 24 24" class="w-3.5 h-3.5 fill-[#A88A45] group-hover/wa:fill-green-600 transition-colors"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0012.04 2m0 1.67a8.2 8.2 0 018.24 8.24c0 4.55-3.7 8.24-8.25 8.24a8.2 8.2 0 01-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.18 8.18 0 01-1.26-4.38c0-4.55 3.7-8.24 8.25-8.24m-4.53 4.72c-.16 0-.42.06-.64.31s-.85.83-.85 2.03.87 2.36.99 2.52c.12.16 1.7 2.6 4.13 3.64.58.25 1.03.4 1.38.51.58.19 1.11.16 1.53.1.47-.07 1.44-.59 1.64-1.16.2-.57.2-1.06.14-1.16-.06-.1-.22-.16-.47-.28s-1.44-.71-1.66-.79-.39-.12-.55.12c-.16.24-.63.79-.77.95-.14.16-.28.18-.53.06-.24-.12-1.02-.38-1.95-1.2-.72-.64-1.2-1.44-1.35-1.68-.14-.24-.02-.37.11-.5.11-.11.24-.28.36-.42.12-.14.16-.24.24-.4.08-.16.04-.3-.02-.42-.06-.12-.55-1.35-.76-1.84-.2-.48-.4-.42-.55-.42h-.47" /></svg></div></a></span>`).join('') : `<div class="w-6 h-6 rounded bg-white shadow-sm flex items-center justify-center shrink-0"><i data-lucide="phone" class="w-3.5 h-3.5 text-[#A88A45]"></i></div><span class="font-medium text-slate-400">لا يوجد رقم</span>`}</div>
                                </div>
                                
                                ${(() => {
                                    if (b.eventType !== 'photoshoot' || !b.photoshoot || b.photoshoot.sub === 'prep') return '';
                                    const pr = Number(b.photoshoot.price) || 0, pd = Number(b.photoshoot.paid) || 0, rm = Math.max(0, pr - pd);
                                    return `<div class="mt-4 grid grid-cols-3 gap-2 text-center">
                                        <div class="bg-slate-50 border border-slate-100 rounded-xl py-2"><div class="text-[11px] font-bold text-slate-400">السعر</div><div class="text-sm font-black text-slate-700">${fmtEGP(pr)}</div></div>
                                        <div class="bg-emerald-50 border border-emerald-100 rounded-xl py-2"><div class="text-[11px] font-bold text-emerald-600">المدفوع</div><div class="text-sm font-black text-emerald-700">${fmtEGP(pd)}</div></div>
                                        <div class="${rm > 0 ? 'bg-red-50 border-red-100' : 'bg-emerald-50 border-emerald-100'} border rounded-xl py-2"><div class="text-[11px] font-bold ${rm > 0 ? 'text-red-500' : 'text-emerald-600'}">المتبقي</div><div class="text-sm font-black ${rm > 0 ? 'text-red-600' : 'text-emerald-700'}">${fmtEGP(rm)}</div></div>
                                    </div>`;
                                })()}

                                ${b.notes ? `
                                <div class="mt-4 p-3 bg-amber-50/50 rounded-xl text-sm text-amber-900 border border-amber-100/50 flex items-start gap-2">
                                    <i data-lucide="info" class="w-4 h-4 mt-0.5 text-amber-600 shrink-0"></i>
                                    <p class="leading-relaxed font-medium">${escapeHtml(b.notes)}</p>
                                </div>` : ''}

                                ${(isAdmin && getAdminNote(b)) ? `
                                <div class="mt-3 p-3 bg-violet-50 rounded-xl text-sm text-violet-900 border border-violet-200 flex items-start gap-2">
                                    <i data-lucide="lock" class="w-4 h-4 mt-0.5 text-violet-600 shrink-0"></i>
                                    <div class="min-w-0 flex-1">
                                        <div class="text-[11px] font-black text-violet-600 mb-0.5">ملاحظة خاصة — للأدمن فقط</div>
                                        <p class="leading-relaxed font-medium whitespace-pre-wrap break-words">${escapeHtml(getAdminNote(b))}</p>
                                    </div>
                                    <button type="button" onclick="event.stopPropagation(); openBookingNoteEditor('${b.id}')" class="shrink-0 p-1.5 rounded-lg text-violet-700 hover:bg-violet-100" title="تعديل الملاحظة الخاصة"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                                </div>` : (isAdmin ? `
                                <button type="button" onclick="event.stopPropagation(); openBookingNoteEditor('${b.id}')" class="mt-3 w-full text-xs font-black text-violet-700 bg-violet-50 border border-dashed border-violet-200 rounded-xl py-2 flex items-center justify-center gap-1.5">
                                    <i data-lucide="lock" class="w-3.5 h-3.5"></i> إضافة ملاحظة خاصة (للأدمن فقط)
                                </button>` : '')}

                                ${(() => {
                                    if (b.eventType !== 'wedding' || !b.wedding) return '';
                                    const rows = weddingSummaryRows(b).filter(r => r[0] !== 'المنيو' && r[0] !== 'ملاحظات المنيو');
                                    const remainingClass = (b.wedding.remaining > 0) ? 'text-red-600' : 'text-emerald-700';
                                    // منيو الباقة
                                    const pkg = state.weddingSettings.packages.find(p => p.id === b.wedding.packageId);
                                    const menuItems = (b.wedding.menuItems && b.wedding.menuItems.filter(m => m.trim()).length) ? b.wedding.menuItems.filter(m => m.trim()) : (pkg && pkg.menuItems ? pkg.menuItems.filter(m => m.trim()) : []);
                                    const menuNotes = (b.wedding.menuNotes && b.wedding.menuNotes.trim()) ? b.wedding.menuNotes.trim() : (pkg && pkg.menuNotes ? pkg.menuNotes.trim() : '');
                                    const menuHtml = (menuItems.length || menuNotes) ? `
                                        <div class="mt-3 pt-3 border-t border-[#6E1418]/10">
                                            <div class="flex items-center gap-1.5 text-[11px] font-black text-[#A88A45] mb-2"><i data-lucide="utensils" class="w-3.5 h-3.5"></i> منيو الباقة</div>
                                            ${menuItems.length ? `<div class="flex flex-wrap gap-1.5 mb-2">${menuItems.map(item => `<span class="text-xs font-bold bg-[#A88A45]/10 text-[#8f753a] px-2.5 py-1 rounded-lg border border-[#A88A45]/20" style="max-width:100%;white-space:normal;overflow-wrap:anywhere;line-height:1.6">${escapeHtml(item)}</span>`).join('')}</div>` : ''}
                                            ${menuNotes ? `<p class="text-xs text-slate-500 font-medium bg-amber-50 rounded-lg px-2.5 py-1.5 border border-amber-100">${escapeHtml(menuNotes)}</p>` : ''}
                                        </div>` : '';
                                    return `<div class="mt-4 p-3 bg-[#6E1418]/5 rounded-xl border border-[#6E1418]/10 space-y-1.5 text-sm">
                                        <div class="flex items-center gap-1.5 text-[11px] font-black text-[#6E1418] mb-1"><i data-lucide="gem" class="w-3.5 h-3.5"></i> تفاصيل باقة الفرح</div>
                                        ${rows.map((r, i) => `<div class="flex justify-between gap-3 ${i === rows.length - 1 ? 'font-black ' + remainingClass : 'text-slate-600'}"><span class="shrink-0 whitespace-nowrap">${r[0]}</span><span class="font-bold min-w-0" style="overflow-wrap:anywhere">${escapeHtml(String(r[1]))}</span></div>`).join('')}
                                        ${menuHtml}
                                    </div>`;
                                })()}

                                ${(() => {
                                    if (!isAdmin || b.eventType !== 'wedding') return '';
                                    const waIcon = '<svg viewBox="0 0 24 24" class="w-4 h-4 fill-current"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0012.04 2m0 1.67a8.2 8.2 0 018.24 8.24c0 4.55-3.7 8.24-8.25 8.24a8.2 8.2 0 01-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.18 8.18 0 01-1.26-4.38c0-4.55 3.7-8.24 8.25-8.24"/></svg>';
                                    const row = (key) => `<div class="space-y-1.5">
                                        <div class="flex items-center justify-between gap-2">
                                            <div class="text-xs font-black text-slate-700">${VENDOR_WA_LABELS[key]}</div>
                                            <a href="${buildVendorWhatsAppUrl(b.id, key, true) || '#'}" target="_blank" rel="noopener" onclick="event.stopPropagation(); return prepareVendorWhatsApp(this, '${b.id}', '${key}', true)" class="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-green-700 bg-white border border-green-200 hover:bg-green-50 active:bg-green-100 px-2.5 py-1 rounded-lg no-underline" title="اختيار شخص آخر من واتساب">${waIcon.replace('w-4 h-4', 'w-3.5 h-3.5')} إرسال</a>
                                        </div>
                                        <div class="flex items-stretch gap-2">
                                            <input type="text" dir="rtl" id="vendor-wa-${key}-${b.id}" data-vendor="${key}" value="${escapeHtml((b.vendors && b.vendors[key]) || '')}" placeholder="اكتب اسم المتعهد" maxlength="60" onchange="saveBookingVendor('${b.id}', '${key}', this)" class="vendor-wa-name flex-1 min-w-0 text-base font-bold rounded-lg border border-slate-300 px-3 py-2 bg-white outline-none focus:border-[#A88A45]">
                                                                                    </div>
                                    </div>`;
                                    return `<div class="mt-4 p-3 bg-green-50/60 rounded-xl border border-green-100 space-y-3 text-sm">
                                        <div class="flex items-center gap-1.5 text-[11px] font-black text-green-700 mb-1">${waIcon} إرسال تفاصيل الفرح عبر واتساب</div>
                                        ${row('dj')}${row('studio')}${row('decor')}
                                    </div>`;
                                })()}

                                ${(() => {
                                    if (b.eventType !== 'other' || !b.otherMenu || !b.otherMenu.menus) return '';
                                    const otC = otherEventTotals(b.otherMenu);
                                    const menus = otC.days.flatMap(d => d.menus);
                                    if (!menus.length) return '';
                                    const multiDay = otC.days.length > 1;
                                    const dayFirst = new Map(), dayLast = new Map();
                                    otC.days.forEach(d => { dayFirst.set(d.menus[0], d); dayLast.set(d.menus[d.menus.length - 1], d); });
                                    const fmtMenuDate = (d) => d ? d.split('-').reverse().join('/') : '';
                                    return `<div class="mt-4 p-3 bg-[#6E1418]/5 rounded-xl border border-[#6E1418]/10 space-y-3 text-sm">
                                        <div class="flex items-center gap-1.5 text-[11px] font-black text-[#6E1418] mb-1"><i data-lucide="utensils" class="w-3.5 h-3.5"></i> منيو المناسبة</div>
                                        ${menus.map((m, i) => {
                                            const menuItems = (m.items || []).filter(it => it.trim());
                                            const menuNotes = (m.notes || '').trim();
                                            const dt = [fmtMenuDate(m.date), m.time].filter(Boolean).join(' — ');
                                            const hallName = (m.hallName || '').trim();
                                            const guests = m.guests || 0;
                                            const price = m.pricePerPerson || 0;
                                            const total = (m.total !== undefined && m.total !== null) ? m.total : (guests * price);
                                            const perTotal = total - otherMenuAcTotal(m);
                                            return `${multiDay && dayFirst.has(m) ? `<div class="${i > 0 ? 'mt-1 ' : ''}text-xs font-black text-white bg-[#6E1418] rounded-lg px-2.5 py-1">يوم ${otherDayLabel(dayFirst.get(m).date)}</div>` : ''}<div class="${i > 0 && !(multiDay && dayFirst.has(m)) ? 'pt-3 border-t border-[#6E1418]/10' : ''} space-y-1.5">
                                                ${(menus.length > 1 || dt || hallName) ? `<div class="flex items-center justify-between flex-wrap gap-1.5 text-[11px] font-bold text-slate-500">
                                                    <span>${escapeHtml(otherMenuTitle(m, menus.length > 1 ? 'منيو' : ''))}</span>
                                                    <span class="flex items-center gap-2 flex-wrap">
                                                        ${hallName ? `<span class="flex items-center gap-1 text-[#6E1418]"><i data-lucide="map-pin" class="w-3 h-3"></i>${escapeHtml(hallName)}</span>` : ''}
                                                        ${dt ? `<span class="flex items-center gap-1 text-[#8f753a]"><i data-lucide="calendar-clock" class="w-3 h-3"></i>${escapeHtml(dt)}</span>` : ''}
                                                    </span>
                                                </div>` : ''}
                                                ${menuItems.length ? `<div class="flex flex-wrap gap-1.5">${menuItems.map(item => `<span class="text-xs font-bold bg-[#A88A45]/10 text-[#8f753a] px-2.5 py-1 rounded-lg border border-[#A88A45]/20" style="max-width:100%;white-space:normal;overflow-wrap:anywhere;line-height:1.6">${escapeHtml(item)}</span>`).join('')}</div>` : ''}
                                                ${(guests > 0 || price > 0) ? `<div class="flex justify-between text-xs font-bold text-slate-600"><span>${guests} فرد × ${fmtEGP(price)}</span><span class="text-[#6E1418]">${fmtEGP(perTotal)}</span></div>` : ''}
                                                ${otherMenuAcDetailsHtml(m, total)}
                                                ${menuNotes ? `<p class="text-xs text-slate-500 font-medium bg-amber-50 rounded-lg px-2.5 py-1.5 border border-amber-100">${escapeHtml(menuNotes)}</p>` : ''}
                                            </div>${multiDay && dayLast.has(m) ? `<div class="flex justify-between text-xs font-black text-[#6E1418] bg-white/70 rounded-lg px-2.5 py-1.5 border border-[#6E1418]/10"><span>إجمالي يوم ${otherDayLabel(dayLast.get(m).date)}</span><span>${fmtEGP(dayLast.get(m).total)}</span></div>` : ''}`;
                                        }).join('')}
                                    </div>`;
                                })()}

                                ${(() => {
                                    if (b.eventType !== 'other' || !b.otherMenu || !Array.isArray(b.otherMenu.equipment) || !b.otherMenu.equipment.length) return '';
                                    const eqs = b.otherMenu.equipment;
                                    const eqSum = eqs.reduce((sum, e) => sum + (Number(e.total) || 0), 0);
                                    return `<div class="mt-4 p-3 bg-[#6E1418]/5 rounded-xl border border-[#6E1418]/10 space-y-1.5 text-sm">
                                        <div class="flex items-center gap-1.5 text-[11px] font-black text-[#6E1418] mb-1"><i data-lucide="presentation" class="w-3.5 h-3.5"></i> التجهيزات</div>
                                        ${eqs.map(e => `<div class="flex justify-between gap-2 text-xs font-bold text-slate-600"><span dir="auto">${escapeHtml(e.name)}${(Number(e.qty) || 1) > 1 ? ' × ' + Number(e.qty) : ''}${(Number(e.days) || 1) > 1 ? ' × ' + Number(e.days) + ' يوم' : ''}</span><span class="shrink-0">${fmtEGP(e.total)}</span></div>`).join('')}
                                        <div class="flex justify-between text-xs font-black text-[#6E1418] pt-1.5 border-t border-[#6E1418]/10"><span>إجمالي التجهيزات</span><span>${fmtEGP(eqSum)}</span></div>
                                    </div>`;
                                })()}

                                ${(() => {
                                    if (b.eventType !== 'other' || !b.otherMenu) return '';
                                    const ot = otherEventTotals(b.otherMenu);
                                    const hasEq = Array.isArray(b.otherMenu.equipment) && b.otherMenu.equipment.length;
                                    if (!(ot.days.length > 1 || hasEq) || ot.grand <= 0) return '';
                                    return `<div class="mt-4 p-3 bg-[#6E1418]/5 rounded-xl border border-[#6E1418]/10 space-y-1.5 text-sm">
                                        <div class="flex items-center gap-1.5 text-[11px] font-black text-[#6E1418] mb-1"><i data-lucide="calculator" class="w-3.5 h-3.5"></i> إجمالي المناسبة</div>
                                        ${ot.days.map(d => `<div class="flex justify-between text-xs font-bold text-slate-600"><span>إجمالي يوم ${otherDayLabel(d.date)}</span><span>${fmtEGP(d.total)}</span></div>`).join('')}
                                        ${ot.equipTotal > 0 ? `<div class="flex justify-between text-xs font-bold text-slate-600"><span>إجمالي التجهيزات</span><span>${fmtEGP(ot.equipTotal)}</span></div>` : ''}
                                        <div class="flex justify-between text-sm font-black text-[#6E1418] pt-1.5 border-t border-[#6E1418]/10"><span>الإجمالي الكلي</span><span>${fmtEGP(ot.grand)}</span></div>
                                    </div>`;
                                })()}

                                ${(() => {
                                    if (b.eventType !== 'other' || !b.otherMenu) return '';
                                    const pays = (Array.isArray(b.otherMenu.payments) ? b.otherMenu.payments : []).filter(n => Number(n) > 0);
                                    if (!pays.length) return '';
                                    const mTotal = (b.otherMenu.menus || []).reduce((sum, m) => sum + ((m.total !== undefined && m.total !== null) ? Number(m.total) : (Number(m.guests) || 0) * (Number(m.pricePerPerson) || 0)), 0);
                                    const eTotal = (b.otherMenu.equipment || []).reduce((sum, e) => sum + (Number(e.total) || 0), 0);
                                    const grand = mTotal + eTotal;
                                    const paid = pays.reduce((s, n) => s + Number(n), 0);
                                    const rem = grand - paid;
                                    return `<div class="mt-4 p-3 bg-[#6E1418]/5 rounded-xl border border-[#6E1418]/10 space-y-1.5 text-sm">
                                        <div class="flex items-center gap-1.5 text-[11px] font-black text-[#6E1418] mb-1"><i data-lucide="wallet" class="w-3.5 h-3.5"></i> المقدمات والمتبقي</div>
                                        <div class="flex justify-between text-slate-600"><span>الإجمالي</span><span class="font-bold">${fmtEGP(grand)}</span></div>
                                        ${pays.map((n, i) => `<div class="flex justify-between text-emerald-700"><span>${pays.length > 1 ? 'مقدم ' + (i + 1) : 'مقدم حجز'}</span><span class="font-bold">${fmtEGP(n)}</span></div>`).join('')}
                                        <div class="flex justify-between font-black ${rem > 0 ? 'text-red-600' : 'text-emerald-700'} pt-1.5 border-t border-[#6E1418]/10"><span>المتبقي</span><span>${fmtEGP(rem)}</span></div>
                                    </div>`;
                                })()}

                                ${(() => {
                                    const bImages = getBookingImages(b);
                                    if (!bImages.length) return '';
                                    const thumbs = bImages.map((img, i) =>
                                        `<img src="${img.data}" onclick="openBookingImageLightbox('${b.id}', ${i})" class="w-14 h-14 rounded-lg object-cover border border-slate-200 shadow-sm cursor-zoom-in hover:opacity-90 transition-opacity shrink-0">`
                                    ).join('');
                                    return `<div class="mt-4">
                                        <div class="flex items-center gap-1.5 text-[11px] font-bold text-slate-400 mb-2"><i data-lucide="image" class="w-3.5 h-3.5"></i> الصور (${bImages.length})</div>
                                        <div class="flex flex-wrap gap-2">${thumbs}</div>
                                    </div>`;
                                })()}
                                
                                <div class="mt-4 pt-3 border-t border-slate-100 space-y-2.5">
                                    <div class="flex items-center gap-2 flex-wrap">
                                        <div class="flex items-center gap-1.5 text-[11px] font-bold text-slate-400 bg-slate-50 px-2.5 py-1 rounded-lg">
                                            <i data-lucide="at-sign" class="w-3 h-3"></i> بواسطة: ${b.createdBy.split('@')[0]}
                                        </div>
                                        ${b.createdAt ? `<div class="flex items-center gap-1.5 text-[11px] font-bold text-slate-400 bg-slate-50 px-2.5 py-1 rounded-lg"><i data-lucide="calendar-clock" class="w-3 h-3"></i> تاريخ الإنشاء: ${new Date(b.createdAt).toLocaleDateString('ar-EG', {year:'numeric',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'})}</div>` : ''}
                                    </div>
                                    <div class="flex flex-wrap gap-2">
                                        ${(() => {
                                            const bLinks = getBookingLinks(b);
                                            if (bLinks.length === 0) return '';
                                            if (bLinks.length === 1) {
                                                return `<a href="${bLinks[0]}" target="_blank" class="flex-1 min-w-[110px] inline-flex items-center justify-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-800 hover:bg-blue-50 px-3 py-1.5 rounded-lg transition-colors border border-blue-100"><i data-lucide="external-link" class="w-3.5 h-3.5"></i> المرفقات</a>`;
                                            }
                                            const items = bLinks.map((url, i) => `<a href="${url}" target="_blank" rel="noopener"><i data-lucide="external-link" class="w-3.5 h-3.5"></i> مرفق ${i + 1}</a>`).join('');
                                            return `<div class="relative attachment-dropdown-container flex-1 min-w-[110px]">
                                                <button type="button" data-attach-target="attach-dd-${b.id}" onclick="toggleAttachmentDropdown(this, event)" class="w-full inline-flex items-center justify-center gap-1 text-xs font-bold text-blue-600 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-lg border border-blue-100 cursor-pointer">
                                                    <i data-lucide="paperclip" class="w-3.5 h-3.5"></i> المرفقات (${bLinks.length})
                                                </button>
                                                <div id="attach-dd-${b.id}" class="attachment-dropdown hidden">${items}</div>
                                            </div>`;
                                        })()}
                                        <button onclick="emailBooking('${b.id}')" class="flex-1 min-w-[110px] inline-flex items-center justify-center gap-1 text-xs font-bold text-emerald-700 hover:text-white hover:bg-emerald-600 bg-emerald-50 px-3 py-1.5 rounded-lg transition-colors border border-emerald-100">
                                            <i data-lucide="mail" class="w-3.5 h-3.5"></i> إرسال بالبريد
                                        </button>
                                        <button onclick="shareBooking('${b.id}')" class="flex-1 min-w-[110px] inline-flex items-center justify-center gap-1 text-xs font-bold text-teal-700 hover:text-white hover:bg-teal-600 bg-teal-50 px-3 py-1.5 rounded-lg transition-colors border border-teal-100">
                                            <i data-lucide="share-2" class="w-3.5 h-3.5"></i> مشاركة
                                        </button>
                                        <button onclick="printSingleBooking('${b.id}')" class="flex-1 min-w-[110px] inline-flex items-center justify-center gap-1 text-xs font-bold text-[#6E1418] hover:text-white hover:bg-[#6E1418] bg-[#6E1418]/5 px-3 py-1.5 rounded-lg transition-colors border border-[#6E1418]/10">
                                            <i data-lucide="printer" class="w-3.5 h-3.5"></i> طباعة تفاصيل الحجز
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                        ${(canControl || canCopy) ? `
                            <div class="mt-5 pt-4 border-t border-slate-100 flex flex-wrap gap-3">
                                ${canControl ? `
                                <button onclick="editBooking('${b.id}')" class="flex-1 min-w-[110px] px-3 py-2 text-sm font-bold text-blue-700 bg-blue-50 border border-blue-100 rounded-xl hover:bg-blue-600 hover:text-white transition-all flex items-center justify-center gap-2 shadow-sm">
                                    <i data-lucide="edit-3" class="w-4 h-4"></i> تعديل الحجز
                                </button>` : ''}
                                ${canCopy ? `
                                <button onclick="copyBooking('${b.id}')" class="flex-1 min-w-[110px] px-3 py-2 text-sm font-bold text-[#8f753a] bg-[#A88A45]/10 border border-[#A88A45]/30 rounded-xl hover:bg-[#A88A45] hover:text-white transition-all flex items-center justify-center gap-2 shadow-sm">
                                    <i data-lucide="copy" class="w-4 h-4"></i> نسخ الحجز
                                </button>` : ''}
                                ${canControl ? `
                                <button onclick="deleteBooking('${b.id}')" class="flex-1 min-w-[110px] px-3 py-2 text-sm font-bold text-red-700 bg-red-50 border border-red-100 rounded-xl hover:bg-red-600 hover:text-white transition-all flex items-center justify-center gap-2 shadow-sm">
                                    <i data-lucide="trash-2" class="w-4 h-4"></i> إلغاء الحجز
                                </button>` : ''}
                            </div>
                        ` : ''}
                    </div>
                `;
            };

            // كارت مختصر لكل حجز في قائمة اليوم
            const isAdminNow = state.currentUserEmail === ADMIN_EMAIL;
            const renderListCard = (b, i) => {
                const hall = findHall(b.hallId) || { name: '', color: '', border: '', icon: 'calendar' };
                const isOwner = b.createdBy === state.currentUserEmail;
                const hiddenForMe = b.detailsHidden && !isAdminNow;
                const timeTxt = (b.startTime && b.endTime) ? (b.startTime + ' - ' + b.endTime) : 'يوم كامل';
                const delay = Math.min(i, 8) * 70;
                const inner = `
                    <div class="day-card-icon ${hall.color}"><i data-lucide="${hall.icon || 'calendar'}" class="w-5 h-5"></i></div>
                    <div class="flex-1 min-w-0">
                        <div class="flex items-center gap-2 flex-wrap mb-1">
                            <span class="text-[11px] font-black px-2.5 py-0.5 rounded-lg ${hall.color}">${hall.name}</span>
                            ${b.eventType === 'wedding' ? '<span class="text-[11px] font-black px-2 py-0.5 rounded-lg bg-pink-50 text-pink-600">💍 فرح</span>' : ''}
                            ${isOwner ? '<span class="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-[#A88A45]/20 text-[#8f753a] inline-flex items-center gap-1"><i data-lucide="user-check" class="w-3 h-3"></i> حجزي</span>' : ''}
                        </div>
                        <h4 class="font-black text-base text-[#6E1418] truncate">${escapeHtml(b.companyName)}</h4>
                        ${hiddenForMe
                            ? '<div class="flex items-center gap-1.5 text-[11px] font-bold text-slate-400 mt-1"><i data-lucide="eye-off" class="w-3 h-3"></i> التفاصيل مخفية</div>'
                            : `<div class="flex items-center gap-3 text-xs font-bold text-slate-500 mt-1 flex-wrap">
                                   <span class="inline-flex items-center gap-1"><i data-lucide="clock" class="w-3.5 h-3.5 text-[#A88A45]"></i>${timeTxt}</span>
                                   ${_empName(b) ? `<span class="inline-flex items-center gap-1 truncate"><i data-lucide="user" class="w-3.5 h-3.5 text-[#A88A45]"></i>${escapeHtml(_empName(b))}</span>` : ''}
                               </div>`}
                    </div>
                    ${hiddenForMe ? '' : '<i data-lucide="chevron-left" class="w-5 h-5 day-card-chevron shrink-0"></i>'}
                `;
                const cls = `day-card bg-white border border-slate-200 border-r-4 ${hall.border} ${animate ? 'day-card--anim' : ''}`;
                if (hiddenForMe) return `<div class="${cls} day-card--static" style="--d:${delay}ms">${inner}</div>`;
                return `<button type="button" onclick="openBookingFromDay('${b.id}')" class="${cls}" style="--d:${delay}ms">${inner}</button>`;
            };

            // كلاس حركة الانتقال بين الشاشتين
            let viewCls = '';
            if (animate) {
                if (wasOpen && opts.dir === 'forward') viewCls = 'day-view--forward';
                else if (wasOpen && opts.dir === 'back') viewCls = 'day-view--back';
                else viewCls = 'day-view--fresh';
            }

            if (mode === 'list') {
                content.innerHTML = `<div class="day-view ${viewCls}">${dayNoteBoxHtml(dateStr, false)}${allBookings.map(renderListCard).join('')}${tempDayStripHtml(dateStr)}</div>`;
            } else {
                const backBar = allBookings.length > 1
                    ? `<button type="button" onclick="backToDayList()" class="day-back-btn"><i data-lucide="arrow-right" class="w-4 h-4"></i><span>كل حجوزات اليوم (${allBookings.length})</span></button>`
                    : '';
                content.innerHTML = `<div class="day-view ${viewCls}">${dayNoteBoxHtml(dateStr, false)}${backBar}${bookings.map(renderFullCard).join('')}${tempDayStripHtml(dateStr)}</div>`;
            }
            if (animate) content.scrollTop = 0;

            if(typeof lucide!=="undefined") refreshIcons('detailsModal');
            modal.classList.remove('hidden');
        }

        // ─── إرسال تفاصيل الفرح عبر واتساب (دي جي / استديو / ديكور) — للأدمن فقط ───
        const VENDOR_WA_DEFAULTS = { dj: '01222689760', studio: '01011108704', decor: '01271991920' };
        const VENDOR_WA_LABELS   = { dj: 'الدي جي', studio: 'الاستديو', decor: 'متعهد الديكور' };
        // اسم المتعهد (دي جي / استديو / ديكور) — يُحفظ داخل بيانات الحجز نفسه (booking.vendors) فيُزامَن مع Firebase
        // بنفس آلية باقي حقول الحجز (علامة _isDirty + saveLocal)، وللأدمن فقط
        function saveBookingVendor(bookingId, key, inp) {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            const b = state.bookings.find(x => x.id === bookingId);
            if (!b) return;
            const oldVal = (b.vendors && b.vendors[key]) || '';
            if (!ensureOnlineForSave() || !ensureSignedInForSave()) { if (inp) inp.value = oldVal; return; }
            const val = String(inp ? inp.value : '').trim().slice(0, 60);
            if (val === oldVal) { if (inp) inp.value = val; return; }
            const gKey = b.groupId || String(b.id).split('_d')[0];
            state.bookings.forEach(x => {
                if (x.id === b.id || x.groupId === gKey || x.id === gKey) {
                    const v = Object.assign({}, x.vendors || {});
                    if (val) v[key] = val; else delete v[key];
                    x.vendors = v;
                    x._isDirty = true;
                }
            });
            if (inp) inp.value = val;
            saveLocal();
            showToast('✅ تم حفظ اسم المتعهد', 'success');
        }
        function getVendorPhones() {
            let saved = {};
            try { saved = JSON.parse(localStorage.getItem('vendor_wa_phones')) || {}; } catch (e) {}
            return { dj: saved.dj || VENDOR_WA_DEFAULTS.dj, studio: saved.studio || VENDOR_WA_DEFAULTS.studio, decor: saved.decor || VENDOR_WA_DEFAULTS.decor };
        }
        function saveVendorPhone(key, val) {
            const cur = getVendorPhones();
            cur[key] = String(val || '').trim() || VENDOR_WA_DEFAULTS[key];
            try { localStorage.setItem('vendor_wa_phones', JSON.stringify(cur)); } catch (e) {}
            // مزامنة نفس الحقل في باقي كروت الحجوزات المفتوحة
            document.querySelectorAll('.vendor-wa-input[data-vendor="' + key + '"]').forEach(inp => { if (inp.value !== cur[key]) inp.value = cur[key]; });
        }
        function buildVendorWhatsAppUrl(bookingId, key, pickContact) {
            if (state.currentUserEmail !== ADMIN_EMAIL) return '';
            const b = state.bookings.find(x => x.id === bookingId);
            if (!b) return '';
            const inp = document.getElementById('vendor-wa-' + key + '-' + bookingId);
            const phone = (inp ? inp.value : getVendorPhones()[key]) || '';
            // pickContact: من غير رقم — واتساب نفسه بيفتح قايمة اختيار الشخص والرسالة مكتوبة جاهزة
            const link = pickContact ? 'https://wa.me/' : getWhatsAppLink(phone);
            if (!link) return '';
            const hallName = (findHall(b.hallId) || {}).name || b.hallName || '-';
            const dateTxt  = b.startDate ? b.startDate.split('-').reverse().join('/') : '-';
            const w = b.wedding || {};
            const extras = w.extras || [];
            // المطلوب يؤخذ من اسم الإضافة المفعّلة في حقلها الخاص داخل تفاصيل الفرح (كما هو مكتوب في الحجز)
            const activeName = (k) => {
                const ex = extras.find(x => x.key === k && x.active);
                return ex ? String(ex.name || '').trim() : '';
            };
            const keyForVendor = { dj: 'dj', studio: 'video', decor: 'decor' };
            const required = activeName(keyForVendor[key]) || 'لا يوجد';
            const lines = [
                'تاريخ الحفل: ' + dateTxt,
                'القاعة: ' + hallName,
                'رقم تليفون العميل: ' + (b.phone || 'لا يوجد'),
                'المطلوب: ' + required
            ];
            if (key === 'decor') {
                const chairName = activeName('chair');
                if (chairName) lines.push('الكراسي: ' + chairName);
                lines.push('عدد الكراسي المطلوبة: ' + (chairName ? (w.guests || 0) : 0));
            }
            return link + '?text=' + encodeURIComponent(lines.join('\n'));
        }
        // يُستدعى عند الضغط على رابط "إرسال": يحدّث الرابط بأحدث رقم/نص ثم يترك المتصفح يفتحه (يعمل على الموبايل كرابط واتساب العميل)
        function prepareVendorWhatsApp(a, bookingId, key, pickContact) {
            const url = buildVendorWhatsAppUrl(bookingId, key, pickContact);
            if (!url) { showToast('❌ رقم الواتساب غير صحيح', 'error'); return false; }
            a.href = url;
            return true;
        }

        function toggleBookingDetailsVisibility(id) {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            const booking = state.bookings.find(b => b.id === id);
            if (!booking) return;
            booking.detailsHidden = !booking.detailsHidden;
            booking._isDirty = true;
            saveLocal();
            showToast(booking.detailsHidden ? '✅ تم إخفاء تفاصيل هذا الحجز عن باقي المستخدمين' : '✅ تم إظهار تفاصيل هذا الحجز لجميع المستخدمين', 'success');
            const title = document.getElementById('modalDateTitle');
            if (title && title.dataset.date) refreshDayDetails(title.dataset.date);
        }

        function closeDetailsModal() {
            const _m = document.getElementById('detailsModal');
            clearTimeout(window._dayCloseTimer);
            _m.classList.remove('is-closing');
            _m.classList.add('hidden');
            _m.dataset.mode = '';
            _m.dataset.bookingId = '';
            cleanupAttachmentDropdowns();
        }

        // إغلاق بالضغط على الخلفية + زر Escape (في وضع التفاصيل مع أكثر من حجز يرجع للقائمة أولًا)
        (function setupDayModalDismiss() {
            const m = document.getElementById('detailsModal');
            if (!m) return;
            m.addEventListener('click', function (e) { if (e.target === m) closeDetailsModalAnimated(); });
            document.addEventListener('keydown', function (e) {
                if (e.key !== 'Escape' || m.classList.contains('hidden')) return;
                const blockers = ['globalBookingModal', 'copyBookingModal', 'deleteConfirmModal', 'moveConfirmModal'];
                if (blockers.some(id => { const el = document.getElementById(id); return el && !el.classList.contains('hidden'); })) return;
                const d = document.getElementById('modalDateTitle').dataset.date;
                const n = d ? state.bookings.filter(b => b.startDate === d && (state.view === 'dashboard' || !state.selectedHall || b.hallId === state.selectedHall.id)).length : 0;
                if (m.dataset.mode === 'detail' && n > 1) backToDayList(); else closeDetailsModalAnimated();
            });
        })();

        // ─── طباعة تفاصيل الحجز: دوال مشتركة بين الحجز الواحد والطباعة المجمّعة ───
        // بلوك واحد = البانر + جدول التفاصيل + المنيو + الملاحظات + التعهد (للأفراح)
        function buildBookingPrintBlock(b) {
            const hall = findHall(b.hallId) || { name: b.hallId || 'غير معروف' };

            const { startDate, endDate } = getBookingGroupRange(b);

            const fmtDate = d => d ? d.split('-').reverse().join('/') : '-';
            const displayDateOptions = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
            const prettyStart = startDate ? new Date(startDate).toLocaleDateString('ar-EG', displayDateOptions) : '-';
            const prettyEnd = endDate ? new Date(endDate).toLocaleDateString('ar-EG', displayDateOptions) : '-';

            const dateRow = (startDate !== endDate)
                ? `${prettyStart} <span style="color:#A88A45; font-weight:900;">←</span> ${prettyEnd}`
                : prettyStart;

            const timeDisplay = (b.startTime && b.endTime)
                ? `${b.startTime} – ${b.endTime}`
                : (b.startTime || 'يوم كامل');

            const notesDisplay = (b.notes || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const createdAtDisplay = b.createdAt
                ? new Date(b.createdAt).toLocaleDateString('ar-EG', {year:'numeric',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'})
                : '-';
            const escName  = (b.companyName || '-').replace(/</g,'&lt;').replace(/>/g,'&gt;');
            const escPhone = (b.phone || '-').replace(/</g,'&lt;').replace(/>/g,'&gt;');
            const escHall  = (hall.name || '-').replace(/</g,'&lt;').replace(/>/g,'&gt;');
            const acknowledgmentHtml = (b.eventType === 'wedding') ? `
<div class="ack-box">
    <div class="ack-title">تعهد و إقرار</div>
    <div class="ack-line">أتعهد أنا: <strong>${escName}</strong></div>
    <div class="ack-line">تليفون رقم: <strong>${escPhone}</strong></div>
    <div class="ack-text">
        * حمام السباحة آخر موعد لانتهاء الحفل الساعة الثانية عشر منتصف الليل، ويتم غلق الصوت تماماً على حمام السباحة في تمام الساعة الثانية عشر منتصف الليل، بدون أدنى مسؤولية للفندق عن التأخير في بدء الحفل.<br>
        * ميعاد استلام الغرف الطبيعي الساعة الثانية ظهراً، ويتم تسليم الغرف قبل الموعد في حالة وجود إمكانية.<br>
        كما إنني مسؤول مسؤولية كاملة وقانونية أمام جميع الجهات المختصة بعدم إطلاق الألعاب النارية بجميع أنواعها والطلقات النارية أو الصوت داخل محيط الفندق وموقف السيارات الخاص بالفندق، وذلك خلال الحفل المقام بفندق رستا بورسعيد.<br>
        كما أن الفندق غير مسؤول عن تغير الأحوال الجوية وقت الحفل حيث أنه لا يوجد بديل.<br>
        يتم الالتزام بعدد الأشخاص المتفق عليها في الحضور، وفي حالة حضور أفراد إضافية يتم احتساب الفرد بقيمة الوجبة المتفق عليها في الحفل للفرد حتى وإن لم تُقدَّم الوجبة.<br>
        * تعاقد الاستديو: الفندق ما هو إلا وسيط، وأي نزاع يكون بين العميل والاستديو الفندق ليس طرفاً فيه. للعميل الحرية في تغيير الاستديو أو أي من المتعهدين عدا متعهد الفنانين وخصم قيمتهم والتعاقد بمعرفته.<br>
        مقدم حجز 40% من قيمة الحفل لا ترد في حالة الإلغاء، ويسدد باقي الحساب قبل الحفل بيومين، ويعتبر الحفل لاغياً في حالة عدم سداد المبلغ كاملاً.<br>
        ممنوع منعاً باتاً إحضار أي مأكولات أو مشروبات من خارج الفندق.<br>
        استلمت نسخة وأوافق على ما بها من اشتراطات وتعليمات، وإنني مسؤول مسؤولية كاملة وقانونية أمام جميع الجهات المختصة.
    </div>
    <div class="ack-line">بقاعة: <strong>${escHall}</strong></div>
    <div class="ack-line">بتاريخ: <strong class="date-strong">${dateRow}</strong></div>
    <div class="ack-sign">التوقيع: <span class="sig-line"></span></div>
</div>` : (b.eventType === 'other' ? `
<div class="ack-box">
    <div class="ack-title">تعهد و إقرار</div>
    <div class="ack-line">أتعهد أنا: <strong>${escName}</strong></div>
    <div class="ack-line">تليفون رقم: <strong>${escPhone}</strong></div>
    <div class="ack-text">
        مقدم حجز 40% من قيمة الحفل لا ترد في حالة الإلغاء، ويسدد باقي الحساب قبل الحفل بيومين، ويعتبر الحفل لاغياً في حالة عدم سداد المبلغ كاملاً.<br>
        ممنوع منعاً باتاً إحضار أي مأكولات أو مشروبات من خارج الفندق.<br>
        استلمت نسخة وأوافق على ما بها من اشتراطات وتعليمات، وإنني مسؤول مسؤولية كاملة وقانونية أمام جميع الجهات المختصة.
    </div>
    <div class="ack-line">بقاعة: <strong>${escHall}</strong></div>
    <div class="ack-line">بتاريخ: <strong class="date-strong">${dateRow}</strong></div>
    <div class="ack-sign">التوقيع: <span class="sig-line"></span></div>
</div>` : '');

            const rows = [
                ['التاريخ', dateRow],
                ['الوقت', timeDisplay],
                ['رقم الهاتف', b.phone || 'لا يوجد رقم'],
                ['تم الإنشاء بواسطة', (b.createdBy || '-').split('@')[0]],
                ['تاريخ الإنشاء', createdAtDisplay],
            ];
            if (b.eventType === 'other') {
                rows.splice(3, 0, ['نوع المناسبة', 'مناسبة خاصة أخرى']);
            }

            weddingSummaryRows(b, { hideRoomsExtra: true })
                .filter(r => r[0] !== 'المنيو' && r[0] !== 'ملاحظات المنيو' && r[0] !== 'نوع الحجز')
                .forEach(r => rows.push(r));

            // منيو باقة الفرح — تُعرض في صناديق منفصلة وواضحة بدل سطر نصي متلاصق
            let menuBoxHtml = '';
            if (b.eventType === 'wedding' && b.wedding) {
                const wPkg = state.weddingSettings.packages.find(p => p.id === b.wedding.packageId);
                const wMenuItems = (b.wedding.menuItems && b.wedding.menuItems.filter(m => m.trim()).length)
                    ? b.wedding.menuItems.filter(m => m.trim())
                    : (wPkg && wPkg.menuItems ? wPkg.menuItems.filter(m => m.trim()) : []);
                const wMenuNotes = (b.wedding.menuNotes && b.wedding.menuNotes.trim())
                    ? b.wedding.menuNotes.trim()
                    : (wPkg && wPkg.menuNotes ? wPkg.menuNotes.trim() : '');
                if (wMenuItems.length || wMenuNotes) {
                    const itemsGridHtml = wMenuItems.length ? `
                        <div class="menu-grid">
                            ${wMenuItems.map(item => `<div class="menu-item-box">${item.replace(/</g,'&lt;').replace(/>/g,'&gt;')}</div>`).join('')}
                        </div>` : '';
                    const notesHtml = wMenuNotes ? `<div class="menu-notes">${wMenuNotes.replace(/</g,'&lt;').replace(/>/g,'&gt;')}</div>` : '';
                    menuBoxHtml = `
<div class="menu-box">
    <div class="menu-box-title">منيو الباقة</div>
    ${itemsGridHtml}
    ${notesHtml}
</div>`;
                }
            } else if (b.eventType === 'other' && b.otherMenu && b.otherMenu.menus) {
                const fmtMenuDate = d => d ? d.split('-').reverse().join('/') : '';
                const otP = otherEventTotals(b.otherMenu);
                const activeMenus = otP.days.flatMap(d => d.menus);
                const pMultiDay = otP.days.length > 1;
                // كل منيو = محتواه (عنوان + أصناف + سعر + ملاحظات). في المناسبة متعددة الأيام: كل يوم في كارت منفصل
                // (رأس اليوم + منيوهاته + إجمالي اليوم)، وكل كارت لا ينقسم بين ورقتين.
                const menuInner = (m, i) => {
                    const menuItems = (m.items || []).filter(it => it.trim());
                    const menuNotes = (m.notes || '').trim();
                    const dt = [fmtMenuDate(m.date), m.time].filter(Boolean).join(' — ');
                    const metaLine = [m.hallName, dt].filter(Boolean).join(' • ').replace(/</g,'&lt;').replace(/>/g,'&gt;');
                    const guests = m.guests || 0;
                    const price = m.pricePerPerson || 0;
                    const total = (m.total !== undefined && m.total !== null) ? m.total : (guests * price);
                    const itemsGridHtml = menuItems.length ? `
                        <div class="menu-grid">
                            ${menuItems.map(item => `<div class="menu-item-box">${item.replace(/</g,'&lt;').replace(/>/g,'&gt;')}</div>`).join('')}
                        </div>` : '';
                    const pAc = otherMenuAc(m);
                    const pricingHtml = (guests > 0 || price > 0) ? `<div class="menu-notes" style="background:#fdf6f2;border-color:#A88A45;color:#6E1418;">${guests} فرد × ${fmtEGP(price)} = ${fmtEGP(total - otherMenuAcTotal(m))}</div>` : '';
                    const acPrintHtml = pAc.length ? `<div class="menu-notes" style="background:#fdf6f2;border-color:#A88A45;color:#000;">
                        <div style="font-weight:900;color:#6E1418;">الألاكارت والمشروبات</div>
                        ${pAc.map(x => `<div style="display:flex;justify-content:space-between;gap:8px;font-weight:700;"><span dir="auto">${String(x.ar || x.en || '').replace(/</g,'&lt;').replace(/>/g,'&gt;')}${Number(x.qty) > 1 ? ' × ' + Number(x.qty) : ''}</span><span>${fmtEGP((Number(x.price) || 0) * (Number(x.qty) || 0))}</span></div>`).join('')}
                        <div style="display:flex;justify-content:space-between;font-weight:900;color:#6E1418;border-top:1px solid #A88A45;margin-top:3px;padding-top:3px;"><span>إجمالي الألاكارت والمشروبات</span><span>${fmtEGP(otherMenuAcTotal(m))}</span></div>
                        <div style="display:flex;justify-content:space-between;font-weight:900;color:#6E1418;"><span>إجمالي المنيو</span><span>${fmtEGP(total)}</span></div>
                    </div>` : '';
                    const notesHtml = menuNotes ? `<div class="menu-notes">${menuNotes.replace(/</g,'&lt;').replace(/>/g,'&gt;')}</div>` : '';
                    return `<div class="menu-box-title">${otherMenuTitle(m, activeMenus.length > 1 ? 'منيو' : 'منيو المناسبة')}${metaLine ? ' — ' + metaLine : ''}</div>
    ${itemsGridHtml}
    ${pricingHtml}
    ${acPrintHtml}
    ${notesHtml}`;
                };
                if (pMultiDay) {
                    let mi = 0;
                    menuBoxHtml = otP.days.map(d => {
                        const inner = d.menus.map(m => `<div style="margin-top:5px;">${menuInner(m, mi++)}</div>`).join('');
                        return `
<div class="menu-box day-card">
    <div style="font-size:13px;font-weight:900;color:#fff;background:#6E1418;border-radius:4px;padding:3px 8px;-webkit-print-color-adjust:exact;print-color-adjust:exact;">يوم ${otherDayLabel(d.date)}</div>
    ${inner}
    <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:900;color:#6E1418;border-top:1px solid #A88A45;margin-top:5px;padding-top:3px;"><span>إجمالي يوم ${otherDayLabel(d.date)}</span><span>${fmtEGP(d.total)}</span></div>
</div>`;
                    }).join('');
                } else {
                    menuBoxHtml = activeMenus.map((m, i) => `
<div class="menu-box">
    ${menuInner(m, i)}
</div>`).join('');
                }
            }

            if (b.eventType === 'other' && b.otherMenu && Array.isArray(b.otherMenu.equipment) && b.otherMenu.equipment.length) {
                const eqs = b.otherMenu.equipment;
                const eqSum = eqs.reduce((sum, e) => sum + (Number(e.total) || 0), 0);
                const eqRows = eqs.map(e => `<div style="display:flex;justify-content:space-between;gap:8px;font-size:11px;font-weight:700;color:#000;padding:2px 0;"><span dir="auto">${escapeHtml(e.name)}${(Number(e.qty) || 1) > 1 ? ' × ' + Number(e.qty) : ''}${(Number(e.days) || 1) > 1 ? ' × ' + Number(e.days) + ' يوم' : ''}</span><span>${fmtEGP(e.total)}</span></div>`).join('');
                menuBoxHtml += `
<div class="menu-box">
    <div class="menu-box-title">التجهيزات</div>
    ${eqRows}
    <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:900;color:#6E1418;border-top:1px solid #A88A45;margin-top:3px;padding-top:3px;"><span>إجمالي التجهيزات</span><span>${fmtEGP(eqSum)}</span></div>
</div>`;
            }

            // ملخص إجمالي المناسبة (كل الأيام + التجهيزات) — للجميع وليس للأدمن فقط
            if (b.eventType === 'other' && b.otherMenu) {
                const otS = otherEventTotals(b.otherMenu);
                const sHasEq = Array.isArray(b.otherMenu.equipment) && b.otherMenu.equipment.length;
                if ((otS.days.length > 1 || sHasEq) && otS.grand > 0) {
                    const sLine = (label, val) => `<div style="display:flex;justify-content:space-between;gap:8px;font-size:11px;font-weight:700;color:#000;padding:2px 0;"><span>${label}</span><span>${fmtEGP(val)}</span></div>`;
                    menuBoxHtml += `
<div class="menu-box">
    <div class="menu-box-title">إجمالي المناسبة</div>
    ${otS.days.map(d => sLine('إجمالي يوم ' + otherDayLabel(d.date), d.total)).join('')}
    ${otS.equipTotal > 0 ? sLine('إجمالي التجهيزات', otS.equipTotal) : ''}
    <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:900;color:#6E1418;border-top:1px solid #A88A45;margin-top:3px;padding-top:3px;"><span>الإجمالي الكلي</span><span>${fmtEGP(otS.grand)}</span></div>
</div>`;
                }
            }

            // المقدمات والمتبقي للمناسبة الخاصة — لجميع المستخدمين
            if (b.eventType === 'other' && b.otherMenu) {
                const pPays = (Array.isArray(b.otherMenu.payments) ? b.otherMenu.payments : []).filter(n => Number(n) > 0);
                if (pPays.length) {
                    const pMenusTotal = (b.otherMenu.menus || []).reduce((sum, m) => sum + ((m.total !== undefined && m.total !== null) ? Number(m.total) : (Number(m.guests) || 0) * (Number(m.pricePerPerson) || 0)), 0);
                    const pEquipTotal = (b.otherMenu.equipment || []).reduce((sum, e) => sum + (Number(e.total) || 0), 0);
                    const pGrand = pMenusTotal + pEquipTotal;
                    const pPaid = pPays.reduce((s, n) => s + Number(n), 0);
                    const pRem = pGrand - pPaid;
                    const payLines = pPays.map((n, i) => `<div style="display:flex;justify-content:space-between;gap:8px;font-size:11px;font-weight:700;color:#000;padding:2px 0;"><span>${pPays.length > 1 ? 'مقدم ' + (i + 1) : 'مقدم حجز'}</span><span>${fmtEGP(n)}</span></div>`).join('');
                    menuBoxHtml += `
<div class="menu-box">
    <div class="menu-box-title">المبالغ المدفوعة والمتبقي</div>
    <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;color:#000;padding:2px 0;"><span>الإجمالي</span><span>${fmtEGP(pGrand)}</span></div>
    ${payLines}
    <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;color:#000;border-top:1px solid #A88A45;margin-top:3px;padding-top:3px;"><span>إجمالي المدفوع</span><span>${fmtEGP(pPaid)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:900;color:#6E1418;padding-top:2px;"><span>المتبقي</span><span>${fmtEGP(pRem)}</span></div>
</div>`;
                }
            }

            const printLinks = getBookingLinks(b);
            if (printLinks.length) {
                // word-break: الروابط الطويلة (Google Drive مثلاً) لا تخرج عن عرض الصفحة أو تُقطع عند الطباعة
                const linksHtml = printLinks.map((url, i) =>
                    `<div style="word-break:break-all; overflow-wrap:anywhere;">${printLinks.length > 1 ? `مرفق ${i + 1}: ` : ''}<a dir="ltr" href="${escapeHtml(url)}" target="_blank" style="color:#1d4ed8; font-weight:700; unicode-bidi:isolate;">${escapeHtml(url)}</a></div>`
                ).join('');
                rows.push(['روابط المرفقات', linksHtml]);
            }

            const rowsHtml = rows.map(r => `
                <tr>
                    <td class="label">${r[0]}</td>
                    <td class="value${r[0] === 'التاريخ' ? ' date-val' : ''}">${r[1]}</td>
                </tr>
            `).join('');

            const html = `
<div class="company-banner">
    <div class="cb-label">${b.eventType === 'wedding' ? 'الاسم' : 'الشركة / الجهة'}</div>
    <div class="cb-value">${(b.companyName || '-').replace(/</g,'&lt;')}</div>
    <div class="cb-hall">${hall.name}</div>
</div>
<table>
    <tbody>${rowsHtml}</tbody>
</table>
${menuBoxHtml}
${notesDisplay ? `
<div class="notes-box">
    <div class="nb-title">ملاحظات</div>
    <div class="nb-text">${notesDisplay}</div>
</div>
` : ''}
${acknowledgmentHtml}`;
            return { html, hasNotes: !!notesDisplay, hasAck: !!acknowledgmentHtml };
        }

        function bookingPrintCss(hasNotes, hasAck) {
            return `
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
        font-family: 'Noto Sans Arabic', sans-serif;
        background: #ffffff;
        color: #1e293b;
        direction: rtl;
        padding: 8px 16px;
        font-size: 11px;
        line-height: 1.15;
    }
    .page-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 6px;
        padding-bottom: 5px;
        border-bottom: 2px solid #6E1418;
    }
    .logo-area { display: flex; align-items: center; gap: 10px; }
    .logo-box {
        width: 30px; height: 30px;
        background: linear-gradient(135deg, #6E1418, #8a1c22);
        border-radius: 8px;
        display: flex; align-items: center; justify-content: center;
        color: white; font-size: 15px; font-weight: 900;
    }
    .hotel-name { font-size: 14px; font-weight: 900; color: #6E1418; line-height: 1.2; }
    .hotel-sub { font-size: 9px; color: #94a3b8; font-weight: 600; margin-top: 0px; }
    .meta-area { text-align: left; }
    .print-date-label { font-size: 9.5px; color: #94a3b8; font-weight: 600; }
    .print-date-val { font-size: 11.5px; font-weight: 700; color: #475569; margin-top: 1px; }
    .doc-title {
        font-size: 12.5px; font-weight: 900;
        color: #334155;
        margin-bottom: 5px;
        display: flex; align-items: center; gap: 8px;
    }
    .doc-title::before {
        content: '';
        display: inline-block;
        width: 4px; height: 14px;
        background: #A88A45;
        border-radius: 4px;
    }
    .company-banner {
        border-bottom: 2px solid #A88A45;
        padding: 4px 2px 8px;
        margin-bottom: 8px;
        display: flex;
        flex-direction: column;
        gap: 1px;
    }
    .company-banner .cb-label { font-size: 9.5px; opacity: 0.75; font-weight: 700; letter-spacing: 0.4px; color: #64748b; }
    .company-banner .cb-value { font-size: 14px; font-weight: 900; color: #334155; }
    .company-banner .cb-hall { font-size: 15px; font-weight: 900; color: #6E1418; margin-top: 2px; }
    table {
        width: 100%;
        border-collapse: collapse;
        font-size: 10.5px;
        border: 1px solid #f1f5f9;
        border-radius: 8px;
        overflow: hidden;
    }
    tbody tr { border-bottom: 1px solid #f1f5f9; }
    tbody tr:last-child { border-bottom: none; }
    tbody tr:nth-child(even) { background: #fafafa; }
    td.label {
        padding: 2.5px 12px;
        font-weight: 800;
        color: #6E1418;
        width: 140px;
        background: #fdf6f2;
        white-space: nowrap;
        border-right: 3px solid #A88A45;
        line-height: 1.25;
    }
    td.value {
        padding: 2.5px 12px;
        color: #334155;
        font-weight: 600;
        line-height: 1.25;
    }
    /* التاريخ: خط أكبر + بولد + أسود صريح لوضوح أعلى */
    td.value.date-val {
        font-size: 17px;
        font-weight: 900;
        color: #000000;
        padding-top: 4px;
        padding-bottom: 4px;
    }
    td.value.date-val span, .date-strong, .date-strong span { color: #000000 !important; }
    .date-strong { font-size: 14px; font-weight: 900; }
    .menu-box {
        break-inside: avoid;
        page-break-inside: avoid;
        margin-top: 5px;
        background: #fdf6f2;
        border: 1px solid #A88A45;
        border-radius: 8px;
        padding: 6px 12px;
    }
    .menu-box-title {
        font-size: 10.5px;
        font-weight: 900;
        color: #6E1418;
        margin-bottom: 5px;
        padding-bottom: 3px;
        border-bottom: 1px solid #A88A45;
    }
    .menu-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 5px;
        margin-bottom: 4px;
    }
    .menu-item-box {
        background: #ffffff;
        border: 1px solid #A88A45;
        border-radius: 6px;
        padding: 5px 8px;
        font-size: 13px;
        font-weight: 900;
        color: #000000;
        text-align: center;
        line-height: 1.3;
            overflow-wrap: anywhere;
    }
    .menu-notes {
        font-size: 12.5px;
        color: #78350f;
        font-weight: 700;
        background: #fffbeb;
        border: 1px solid #fde68a;
        border-radius: 6px;
        padding: 4px 10px;
        line-height: 1.4;
    }
    ${hasNotes ? `
    .notes-box {
        margin-top: 5px;
        background: #fffbeb;
        border: 1px solid #fde68a;
        border-radius: 8px;
        padding: 4px 12px;
    }
    .notes-box .nb-title { font-size: 12px; font-weight: 900; color: #92400e; margin-bottom: 3px; }
    .notes-box .nb-text { font-size: 14px; color: #78350f; font-weight: 700; line-height: 1.4; white-space: pre-wrap; }
    ` : ''}
    ${hasAck ? `
    .ack-box {
        margin-top: 5px;
        background: #fafafa;
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        padding: 6px 12px;
    }
    .ack-title {
        font-size: 11px; font-weight: 900; color: #6E1418;
        text-align: center;
        margin-bottom: 4px;
        padding-bottom: 3px;
        border-bottom: 1px solid #e2e8f0;
    }
    .ack-line { font-size: 10px; color: #334155; font-weight: 700; margin-bottom: 2px; }
    .ack-line strong { color: #6E1418; }
    .ack-text { font-size: 9px; color: #475569; font-weight: 500; line-height: 1.35; text-align: justify; margin: 3px 0; }
    .ack-sign { font-size: 10px; color: #334155; font-weight: 700; margin-top: 6px; display: flex; align-items: center; gap: 6px; }
    .ack-sign .sig-line { display: inline-block; width: 160px; border-bottom: 1px solid #94a3b8; height: 12px; }
    ` : ''}
    .footer {
        margin-top: 6px;
        padding-top: 4px;
        border-top: 1px solid #e2e8f0;
        display: flex;
        justify-content: space-between;
        font-size: 8.5px;
        color: #94a3b8;
        font-weight: 600;
    }
    @media print {
        body { padding: 0; }
        @page { size: A4 portrait; margin: 6mm 9mm; }
        .company-banner { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        td.label { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
`;
        }

        function bookingPrintHeaderHtml(printDate) {
            return `<div class="page-header">
    <div class="logo-area">
        <div class="logo-box">R</div>
        <div>
            <div class="hotel-name">رستا بورسعيد</div>
            <div class="hotel-sub">Resta Port Said Hotel</div>
        </div>
    </div>
    <div class="meta-area">
        <div class="print-date-label">تاريخ الطباعة</div>
        <div class="print-date-val">${printDate}</div>
    </div>
</div>`;
        }

        function bookingPrintFooterHtml(printDate) {
            return `<div class="footer">
    <span>نظام إدارة حجوزات رستا – Resta Events Booking System</span>
    <span>${printDate}</span>
</div>`;
        }

        function bookingPrintDateLabel() {
            return new Date().toLocaleDateString('ar-EG', {
                weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
            });
        }

        function printSingleBooking(bookingId) {
            const b = state.bookings.find(x => x.id == bookingId || x.id === bookingId);
            if (!b) {
                showToast('لم يتم العثور على بيانات الحجز', 'error');
                return;
            }

            const blk = buildBookingPrintBlock(b);
            const printDate = bookingPrintDateLabel();

            const printHtml = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<title>تفاصيل الحجز – ${(b.companyName || '').replace(/</g,'&lt;')}</title>
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Arabic:wght@400;600;700;900&display=swap" rel="stylesheet">
<style>
${bookingPrintCss(blk.hasNotes, blk.hasAck)}
</style>
</head>
<body>
${bookingPrintHeaderHtml(printDate)}
<div class="doc-title">تفاصيل الحجز</div>
${blk.html}
${bookingPrintFooterHtml(printDate)}
<script>
    window.onload = function() {
        setTimeout(function() { window.print(); }, 600);
    };
<\/script>
</body>
</html>`;

            const win = window.open('', '_blank', 'width=900,height=750,scrollbars=yes');
            if (!win) {
                showToast('يرجى السماح بفتح النوافذ المنبثقة في المتصفح', 'error');
                return;
            }
            win.document.write(printHtml);
            win.document.close();
        }

        // ─── طباعة تفاصيل حجوزات فترة (عدة أيام) — كل حجز في صفحة مستقلة ───
        function localTodayStr() {
            const t = new Date();
            const pad = n => String(n).padStart(2, '0');
            return t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate());
        }

        function getBookingsForPrintRange(from, to) {
            const isAdmin = state.currentUserEmail === ADMIN_EMAIL;
            const sorted = [...state.bookings].sort((a, b) => {
                if (a.startDate !== b.startDate) return (a.startDate || '').localeCompare(b.startDate || '');
                return (a.startTime || '').localeCompare(b.startTime || '');
            });
            const seen = new Set();
            const list = [];
            let skippedHidden = 0;
            sorted.forEach(b => {
                const key = b.groupId || b.id.toString().split('_d')[0];
                if (seen.has(key)) return;
                const r = getBookingGroupRange(b);
                if (!r.startDate || r.endDate < from || r.startDate > to) return;
                seen.add(key);
                // الحجوزات المخفية تفاصيلها لا تظهر لغير الأدمن (نفس قاعدة الشاشة)
                if (b.detailsHidden && !isAdmin) { skippedHidden++; return; }
                list.push(b);
            });
            return { list, skippedHidden };
        }

        function openPrintRangeModal() {
            const today = localTodayStr();
            document.getElementById('printRangeFrom').value = today;
            document.getElementById('printRangeTo').value = today;
            updatePrintRangePreview();
            document.getElementById('printRangeModal').classList.remove('hidden');
            if (typeof lucide !== "undefined") refreshIcons('printRangeModal');
        }

        function closePrintRangeModal() {
            document.getElementById('printRangeModal').classList.add('hidden');
        }

        function setPrintRangePreset(kind) {
            const today = localTodayStr();
            let from = today, to = today;
            if (kind === 'tomorrow') { from = to = addDaysToDateStr(today, 1); }
            else if (kind === 'week') { to = addDaysToDateStr(today, 6); }
            else if (kind === 'month') {
                const t = new Date();
                const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
                to = today.slice(0, 8) + String(last).padStart(2, '0');
            }
            document.getElementById('printRangeFrom').value = from;
            document.getElementById('printRangeTo').value = to;
            updatePrintRangePreview();
        }

        let printRangeCurrent = []; // الحجوزات المعروضة حالياً في قايمة الاختيار

        function updatePrintRangePreview() {
            const from = document.getElementById('printRangeFrom').value;
            const to = document.getElementById('printRangeTo').value;
            const prev = document.getElementById('printRangePreview');
            const wrap = document.getElementById('printRangeListWrap');
            const listBox = document.getElementById('printRangeList');
            printRangeCurrent = [];
            listBox.innerHTML = '';
            wrap.classList.add('hidden');
            if (!from || !to) { prev.textContent = 'اختر تاريخ البداية والنهاية'; updatePrintRangeSelection(); return; }
            if (to < from) { prev.textContent = 'تاريخ النهاية قبل تاريخ البداية'; updatePrintRangeSelection(); return; }
            const { list, skippedHidden } = getBookingsForPrintRange(from, to);
            printRangeCurrent = list;
            let msg = list.length ? ('عدد الحجوزات في الفترة: ' + list.length) : 'لا توجد حجوزات في هذه الفترة';
            if (skippedHidden) msg += ' (تم استبعاد ' + skippedHidden + ' حجز مخفي التفاصيل)';
            prev.textContent = msg;
            if (list.length) {
                const fmt = d => d ? d.split('-').reverse().join('/') : '-';
                listBox.innerHTML = list.map((b, i) => {
                    const hall = findHall(b.hallId) || { name: b.hallId || 'غير معروف' };
                    const r = getBookingGroupRange(b);
                    const dateTxt = r.startDate === r.endDate ? fmt(r.startDate) : (fmt(r.startDate) + ' ← ' + fmt(r.endDate));
                    const timeTxt = (b.startTime && b.endTime) ? (b.startTime + ' – ' + b.endTime) : (b.startTime || 'يوم كامل');
                    return `<label class="flex items-center gap-3 bg-white border border-slate-200 rounded-xl p-3 cursor-pointer">
                        <input type="checkbox" value="${i}" checked onchange="updatePrintRangeSelection()">
                        <div class="min-w-0 flex-1">
                            <div class="font-black text-[#6E1418] text-sm leading-snug break-words">${escapeHtml(b.companyName) || '-'}</div>
                            <div class="text-[11px] font-bold text-slate-500 mt-0.5 break-words">${escapeHtml(hall.name)} • ${dateTxt} • ${escapeHtml(timeTxt)}</div>
                        </div>
                    </label>`;
                }).join('');
                wrap.classList.remove('hidden');
            }
            updatePrintRangeSelection();
        }

        function getPrintRangeSelected() {
            const boxes = Array.from(document.querySelectorAll('#printRangeList input[type="checkbox"]'));
            return boxes.filter(x => x.checked).map(x => printRangeCurrent[Number(x.value)]).filter(Boolean);
        }

        function updatePrintRangeSelection() {
            const boxes = Array.from(document.querySelectorAll('#printRangeList input[type="checkbox"]'));
            const n = boxes.filter(x => x.checked).length;
            const btn = document.getElementById('printRangeConfirmBtn');
            document.getElementById('printRangeConfirmLabel').textContent = boxes.length ? ('طباعة المحدد (' + n + ')') : 'طباعة';
            document.getElementById('printRangeSelCount').textContent = boxes.length ? ('محدد ' + n + ' من ' + boxes.length) : '';
            document.getElementById('printRangeToggleAll').textContent = (boxes.length && n === boxes.length) ? 'إلغاء الكل' : 'تحديد الكل';
            btn.disabled = n === 0;
            btn.classList.toggle('opacity-50', n === 0);
            btn.classList.toggle('cursor-not-allowed', n === 0);
        }

        function togglePrintRangeAll() {
            const boxes = Array.from(document.querySelectorAll('#printRangeList input[type="checkbox"]'));
            const allChecked = boxes.length > 0 && boxes.every(x => x.checked);
            boxes.forEach(x => { x.checked = !allChecked; });
            updatePrintRangeSelection();
        }

        function confirmPrintRange() {
            const from = document.getElementById('printRangeFrom').value;
            const to = document.getElementById('printRangeTo').value;
            if (!from || !to || to < from) { showToast('تأكد من اختيار فترة صحيحة', 'error'); return; }
            const selected = getPrintRangeSelected();
            if (!selected.length) { showToast('اختر حجزاً واحداً على الأقل', 'error'); return; }
            closePrintRangeModal();
            printBookingsRange(selected, from, to);
        }

        function printBookingsRange(list, from, to) {
            const printDate = bookingPrintDateLabel();
            const fmtDate = d => d ? d.split('-').reverse().join('/') : '-';
            const rangeTxt = from === to ? fmtDate(from) : (fmtDate(from) + ' ← ' + fmtDate(to));
            let anyNotes = false, anyAck = false;

            const pages = list.map((b, i) => {
                const blk = buildBookingPrintBlock(b);
                if (blk.hasNotes) anyNotes = true;
                if (blk.hasAck) anyAck = true;
                return `<section class="bk-page">
${bookingPrintHeaderHtml(printDate)}
<div class="doc-title">تفاصيل الحجز <span class="doc-sub">(${i + 1} من ${list.length}) • الفترة: ${rangeTxt}</span></div>
${blk.html}
${bookingPrintFooterHtml(printDate)}
</section>`;
            }).join('\n');

            const printHtml = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<title>تفاصيل الحجوزات ${rangeTxt}</title>
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Arabic:wght@400;600;700;900&display=swap" rel="stylesheet">
<style>
${bookingPrintCss(anyNotes, anyAck)}
    .doc-title .doc-sub { font-size: 10px; color: #94a3b8; font-weight: 700; }
    .bk-page + .bk-page { page-break-before: always; break-before: page; }
</style>
</head>
<body>
${pages}
<script>
    window.onload = function() {
        setTimeout(function() { window.print(); }, 600);
    };
<\/script>
</body>
</html>`;

            const win = window.open('', '_blank', 'width=900,height=750,scrollbars=yes');
            if (!win) {
                showToast('يرجى السماح بفتح النوافذ المنبثقة في المتصفح', 'error');
                return;
            }
            win.document.write(printHtml);
            win.document.close();
        }

        // --- Email Booking Details ---
        const BOOKING_EMAIL_RECIPIENTS = [
            'Ayman.Eltabey@restahotels.com',
            'islam.farhood@restahotels.com',
            'Metwally.Khalil@restahotels.com',
            'mohamed.zaki@restahotels.com',
            'waleed.fahmy@restahotels.com',
            'mohamed.asalam@restahotels.com'
        ];

        function emailBooking(bookingId) {
            const b = state.bookings.find(x => x.id == bookingId || x.id === bookingId);
            if (!b) {
                showToast('لم يتم العثور على بيانات الحجز', 'error');
                return;
            }

            const hall = findHall(b.hallId) || { name: b.hallId || 'غير معروف' };

            // تحديد نطاق التاريخ الفعلي (بنفس منطق الطباعة)
            let startDate = b.startDate, endDate = b.endDate || b.startDate;
            if (b.originalRange && b.originalRange.includes(' to ')) {
                const p = b.originalRange.split(' to ');
                startDate = p[0]; endDate = p[1];
            } else {
                const gKey = b.groupId || b.id.toString().split('_d')[0];
                const groupDays = state.bookings
                    .filter(x => (x.groupId === gKey) || (x.id === gKey))
                    .map(x => x.startDate).sort();
                if (groupDays.length > 0) {
                    startDate = groupDays[0];
                    endDate   = groupDays[groupDays.length - 1];
                }
            }

            const fmtDate = d => d ? d.split('-').reverse().join('/') : '-';
            const dateRow = (startDate !== endDate)
                ? `${fmtDate(startDate)} إلى ${fmtDate(endDate)}`
                : fmtDate(startDate);

            const timeDisplay = (b.startTime && b.endTime)
                ? `${b.startTime} - ${b.endTime}`
                : (b.startTime || 'يوم كامل');

            const createdAtDisplay = b.createdAt
                ? new Date(b.createdAt).toLocaleDateString('ar-EG', {year:'numeric',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'})
                : '-';

            // بدون أسعار — سيتم إرفاق ملف PDF بالأسعار يدويًا مع البريد (من زر الطباعة)
            const lines = [
                'تفاصيل الحجز - رستا بورسعيد',
                '----------------------------------------',
                `الشركة / الجهة: ${b.companyName || '-'}`,
                `القاعة: ${hall.name}`,
                `التاريخ: ${dateRow}`,
                `الوقت: ${timeDisplay}`,
                `القائم بالحجز: ${_empName(b) || 'غير محدد'}`,
                `رقم الهاتف: ${b.phone || 'لا يوجد رقم'}`,
                `تم الإنشاء بواسطة: ${(b.createdBy || '-').split('@')[0]}`,
                `تاريخ الإنشاء: ${createdAtDisplay}`,
            ];

            if (b.eventType === 'other') {
                lines.splice(4, 0, 'نوع المناسبة: مناسبة خاصة أخرى');
            }

            if (b.eventType === 'wedding' && b.wedding) {
                lines.push('', '-- تفاصيل باقة الفرح --', ...weddingSummaryLines(b, { excludePrices: true }));
            }

            // المناسبة الخاصة: كل التفاصيل (المنيو بعدد الأفراد والأسعار + التجهيزات) ثم الملاحظات ثم روابط المرفقات
            if (b.eventType === 'other') {
                lines.push(...otherEventSummaryLines(b));
            }

            if (b.notes) {
                lines.push('', `ملاحظات: ${b.notes}`);
            }

            const emailLinks = getBookingLinks(b);
            if (emailLinks.length) {
                lines.push('', emailLinks.length > 1 ? 'مرفقات (روابط):' : 'مرفقات (رابط):');
                emailLinks.forEach((url, i) => lines.push(emailLinks.length > 1 ? `${i + 1}. ${url}` : url));
            }

            const subject = `تفاصيل الحجز - ${b.companyName || ''} - ${hall.name}`;
            const body = lines.join('\n');
            const mailtoUrl = `mailto:${BOOKING_EMAIL_RECIPIENTS.join(';')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

            // بعض برامج البريد تقتطع الرسائل الطويلة جدًا في رابط mailto — لذلك ننسخ النص كاملًا احتياطيًا
            if (mailtoUrl.length > 6000 && navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(body).then(
                    () => showToast('نص البريد طويل — تم نسخه كاملًا، الصقه في الرسالة إن ظهر ناقصًا', 'success'),
                    () => {}
                );
            }
            window.location.href = mailtoUrl;
        }

        // ═══════════ تجميع منيوهات المناسبة الخاصة حسب اليوم + الإجمالي الكلي (يظهر للجميع وفي الطباعة) ═══════════
        // أصناف ألاكارت Green House المختارة داخل منيو المناسبة: [{key, ar, en, price, qty}] — بند منفصل (سعر × عدد) بجانب سعر الفرد، ويدخل في m.total
        function otherMenuAc(m) { return (m && Array.isArray(m.alacarte)) ? m.alacarte.filter(x => x && Number(x.qty) > 0) : []; }
        function otherMenuAcTotal(m) { return otherMenuAc(m).reduce((s, x) => s + (Number(x.price) || 0) * (Number(x.qty) || 0), 0); }
        // سطور الألاكارت للعرض (تفاصيل الحجز)
        function otherMenuAcDetailsHtml(m, menuTotal) {
            const ac = otherMenuAc(m);
            if (!ac.length) return '';
            return `<div class="space-y-0.5 pt-1 border-t border-dashed border-[#A88A45]/30">
                <div class="text-[10px] font-black text-[#A88A45]">الألاكارت والمشروبات</div>
                ${ac.map(x => `<div class="flex justify-between gap-2 text-xs font-bold text-slate-600"><span dir="auto">${escapeHtml(x.ar || x.en || '')}${Number(x.qty) > 1 ? ' × ' + Number(x.qty) : ''}</span><span class="shrink-0">${fmtEGP((Number(x.price) || 0) * (Number(x.qty) || 0))}</span></div>`).join('')}
                <div class="flex justify-between text-xs font-black text-[#6E1418]"><span>إجمالي الألاكارت والمشروبات</span><span>${fmtEGP(otherMenuAcTotal(m))}</span></div>
                <div class="flex justify-between text-xs font-black text-[#6E1418]"><span>إجمالي المنيو</span><span>${fmtEGP(menuTotal)}</span></div>
            </div>`;
        }
        function otherMenuActive(m) { return !!((m.items && m.items.filter(i => i.trim()).length) || (m.notes && m.notes.trim()) || (m.guests > 0) || (m.pricePerPerson > 0) || otherMenuAc(m).length); }
        function otherMenuTotalOf(m) { return (m.total !== undefined && m.total !== null) ? (Number(m.total) || 0) : (Number(m.guests) || 0) * (Number(m.pricePerPerson) || 0); }
        // عنوان المنيو بدون أرقام: لو اختير Coffee Break أو Set Menu يظهر اسم النوع، وغير كده العنوان الافتراضي
        function otherMenuTitle(m, fallback) {
            if (m && m.coffeeBreakId) return 'Coffee Break';
            if (m && m.setMenuId) return 'Set Menu';
            return fallback || '';
        }
        function otherDayLabel(date) { return date ? date.split('-').reverse().slice(0, 2).join('/') : 'بدون تاريخ'; }
        function otherEventTotals(om) {
            const items = ((om && om.menus) || []).filter(otherMenuActive).map((m, i) => ({ m, i }));
            items.sort((a, b) => {
                const da = a.m.date || '', db = b.m.date || '';
                if (da === db) return a.i - b.i;
                if (!da) return 1;
                if (!db) return -1;
                return da < db ? -1 : 1;
            });
            const days = [];
            items.forEach(x => {
                const d0 = x.m.date || '';
                let d = days[days.length - 1];
                if (!d || d.date !== d0) { d = { date: d0, menus: [], total: 0 }; days.push(d); }
                d.menus.push(x.m);
                d.total += otherMenuTotalOf(x.m);
            });
            const menusTotal = days.reduce((s, d) => s + d.total, 0);
            const equipTotal = ((om && om.equipment) || []).reduce((s, e) => s + (Number(e.total) || 0), 0);
            return { days, menusTotal, equipTotal, grand: menusTotal + equipTotal };
        }

        // سطور تفاصيل المناسبة الخاصة (المنيو + التجهيزات بالأسعار) — تُستخدم في البريد والمشاركة
        function otherEventSummaryLines(b) {
            const lines = [];
            if (b.eventType === 'other' && b.otherMenu && b.otherMenu.menus) {
                const fmtMenuDate = d => d ? d.split('-').reverse().join('/') : '';
                const otL = otherEventTotals(b.otherMenu);
                const activeMenus = otL.days.flatMap(d => d.menus);
                const lMulti = otL.days.length > 1;
                const lFirst = new Map(), lLast = new Map();
                otL.days.forEach(d => { lFirst.set(d.menus[0], d); lLast.set(d.menus[d.menus.length - 1], d); });
                if (activeMenus.length) {
                    lines.push('', '-- منيو المناسبة --');
                    activeMenus.forEach((m, i) => {
                        if (lMulti && lFirst.has(m)) lines.push('', `[ يوم ${otherDayLabel(lFirst.get(m).date)} ]`);
                        const menuItems = (m.items || []).filter(it => it.trim());
                        const menuNotes = (m.notes || '').trim();
                        const dt = [fmtMenuDate(m.date), m.time].filter(Boolean).join(' - ');
                        const guests = m.guests || 0;
                        const price = m.pricePerPerson || 0;
                        const total = (m.total !== undefined && m.total !== null) ? m.total : (guests * price);
                        { const _ttl = otherMenuTitle(m, activeMenus.length > 1 ? 'منيو' : ''); if (_ttl) lines.push(`${_ttl}:`); }
                        if (m.hallName) lines.push(`  القاعة: ${m.hallName}`);
                        if (dt) lines.push(`  الموعد: ${dt}`);
                        if (guests > 0 || price > 0) lines.push(`  عدد الأفراد: ${guests} × ${fmtEGP(price)} = ${fmtEGP(total - otherMenuAcTotal(m))}`);
                        if (menuItems.length) lines.push(`  الأصناف: ${menuItems.join('، ')}`);
                        { const _ac = otherMenuAc(m);
                          if (_ac.length) {
                              lines.push('  الألاكارت والمشروبات:');
                              _ac.forEach(x => lines.push(`    ${x.ar || x.en || ''}${Number(x.qty) > 1 ? ' × ' + Number(x.qty) : ''}: ${fmtEGP((Number(x.price) || 0) * (Number(x.qty) || 0))}`));
                              lines.push(`  إجمالي الألاكارت والمشروبات: ${fmtEGP(otherMenuAcTotal(m))}`);
                              lines.push(`  إجمالي المنيو: ${fmtEGP(total)}`);
                          } }
                        if (menuNotes) lines.push(`  ملاحظات: ${menuNotes}`);
                        if (lMulti && lLast.has(m)) lines.push(`  >> إجمالي يوم ${otherDayLabel(lLast.get(m).date)}: ${fmtEGP(lLast.get(m).total)}`);
                    });
                }
            }

            if (b.eventType === 'other' && b.otherMenu && Array.isArray(b.otherMenu.equipment) && b.otherMenu.equipment.length) {
                const eqs = b.otherMenu.equipment;
                lines.push('', '-- التجهيزات --');
                eqs.forEach(e => lines.push(`  ${e.name}${(Number(e.qty) || 1) > 1 ? ' × ' + Number(e.qty) : ''}${(Number(e.days) || 1) > 1 ? ' × ' + Number(e.days) + ' يوم' : ''}: ${fmtEGP(e.total)}`));
                lines.push(`  إجمالي التجهيزات: ${fmtEGP(eqs.reduce((sum, e) => sum + (Number(e.total) || 0), 0))}`);
            }

            if (b.eventType === 'other' && b.otherMenu) {
                const otT = otherEventTotals(b.otherMenu);
                const tHasEq = Array.isArray(b.otherMenu.equipment) && b.otherMenu.equipment.length;
                if ((otT.days.length > 1 || tHasEq) && otT.grand > 0) {
                    lines.push('', '-- إجمالي المناسبة --');
                    otT.days.forEach(d => lines.push(`  إجمالي يوم ${otherDayLabel(d.date)}: ${fmtEGP(d.total)}`));
                    if (otT.equipTotal > 0) lines.push(`  إجمالي التجهيزات: ${fmtEGP(otT.equipTotal)}`);
                    lines.push(`  الإجمالي الكلي: ${fmtEGP(otT.grand)}`);
                }
            }

            return lines;
        }

        // بناء نص تفاصيل الحجز (نفس محتوى إرسال البريد) لاستخدامه في المشاركة
        function buildBookingShareText(b) {
            const hall = findHall(b.hallId) || { name: b.hallId || 'غير معروف' };

            let startDate = b.startDate, endDate = b.endDate || b.startDate;
            if (b.originalRange && b.originalRange.includes(' to ')) {
                const p = b.originalRange.split(' to ');
                startDate = p[0]; endDate = p[1];
            } else {
                const gKey = b.groupId || b.id.toString().split('_d')[0];
                const groupDays = state.bookings
                    .filter(x => (x.groupId === gKey) || (x.id === gKey))
                    .map(x => x.startDate).sort();
                if (groupDays.length > 0) {
                    startDate = groupDays[0];
                    endDate   = groupDays[groupDays.length - 1];
                }
            }

            const fmtDate = d => d ? d.split('-').reverse().join('/') : '-';
            const dateRow = (startDate !== endDate)
                ? `${fmtDate(startDate)} إلى ${fmtDate(endDate)}`
                : fmtDate(startDate);

            const timeDisplay = (b.startTime && b.endTime)
                ? `${b.startTime} - ${b.endTime}`
                : (b.startTime || 'يوم كامل');

            const createdAtDisplay = b.createdAt
                ? new Date(b.createdAt).toLocaleDateString('ar-EG', {year:'numeric',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'})
                : '-';

            const lines = [
                'تفاصيل الحجز - رستا بورسعيد',
                '----------------------------------------',
                `الشركة / الجهة: ${b.companyName || '-'}`,
                `القاعة: ${hall.name}`,
                `التاريخ: ${dateRow}`,
                `الوقت: ${timeDisplay}`,
                `القائم بالحجز: ${_empName(b) || 'غير محدد'}`,
                `رقم الهاتف: ${b.phone || 'لا يوجد رقم'}`,
                `تم الإنشاء بواسطة: ${(b.createdBy || '-').split('@')[0]}`,
                `تاريخ الإنشاء: ${createdAtDisplay}`,
            ];
            if (b.eventType === 'other') {
                lines.splice(4, 0, 'نوع المناسبة: مناسبة خاصة أخرى');
            }

            if (b.eventType === 'wedding' && b.wedding) {
                lines.push('', '-- تفاصيل باقة الفرح --', ...weddingSummaryLines(b));
            }

            if (b.eventType === 'other') lines.push(...otherEventSummaryLines(b));

            if (b.notes) {
                lines.push('', `ملاحظات: ${b.notes}`);
            }

            const shareLinks = getBookingLinks(b);
            if (shareLinks.length) {
                lines.push('', shareLinks.length > 1 ? 'مرفقات (روابط):' : 'مرفقات (رابط):');
                shareLinks.forEach((url, i) => lines.push(shareLinks.length > 1 ? `${i + 1}. ${url}` : url));
            }

            return {
                title: `تفاصيل الحجز - ${b.companyName || ''} - ${hall.name}`,
                text: lines.join('\n')
            };
        }

        // نسخ تفاصيل الحجز مباشرة عند الضغط على أيقونة المشاركة
        function shareBooking(bookingId) {
            const b = state.bookings.find(x => x.id == bookingId || x.id === bookingId);
            if (!b) {
                showToast('لم يتم العثور على بيانات الحجز', 'error');
                return;
            }

            const { text } = buildBookingShareText(b);
            copyBookingText(text);
        }

        // نسخ النص إلى الحافظة مع بديل احتياطي للمتصفحات القديمة
        function copyBookingText(text) {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text)
                    .then(() => showToast('تم نسخ تفاصيل الحجز، يمكنك لصقها في أي تطبيق', 'success'))
                    .catch(() => legacyCopyText(text));
            } else {
                legacyCopyText(text);
            }
        }

        function legacyCopyText(text) {
            try {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.focus();
                ta.select();
                const ok = document.execCommand('copy');
                document.body.removeChild(ta);
                if (ok) {
                    showToast('تم نسخ تفاصيل الحجز، يمكنك لصقها في أي تطبيق', 'success');
                } else {
                    showToast('تعذّر نسخ النص على هذا المتصفح', 'error');
                }
            } catch (e) {
                showToast('تعذّر نسخ النص على هذا المتصفح', 'error');
            }
        }

        function changeMonth(delta) {
            state.currentMonth += delta;
            if (state.currentMonth > 11) {
                state.currentMonth = 0;
                state.currentYear++;
            } else if (state.currentMonth < 0) {
                state.currentMonth = 11;
                state.currentYear--;
            }
            // عرض الموبايل: لو الشهر الجديد هو الشهر الحالي نحدد النهارده، وإلا نمسح التحديد
            const _now = new Date();
            state.selectedDay = (state.currentMonth === _now.getMonth() && state.currentYear === _now.getFullYear())
                ? _now.toISOString().split('T')[0]
                : null;
            render();
        }


        // ─── عرض الأسبوع (موبايل): قائمة رأسية من السبت إلى الجمعة ─────────
        function parseDateStr(s) { const p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
        function fmtDateStr(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
        function addDaysStr(s, n) { const d = parseDateStr(s); d.setDate(d.getDate() + n); return fmtDateStr(d); }
        // بداية الأسبوع = السبت (السبت=6 → 0، الأحد=0 → 1 ... الجمعة=5 → 6)
        function weekStartOf(s) { const d = parseDateStr(s); return addDaysStr(s, -((d.getDay() + 1) % 7)); }
        function isWeekMode() { return state.calView === 'week' && isMobileCalendar(); }

        function weekRangeLabel() {
            if (!state.weekStart) state.weekStart = weekStartOf(state.selectedDay || new Date().toISOString().split('T')[0]);
            const s = parseDateStr(state.weekStart), e = parseDateStr(addDaysStr(state.weekStart, 6));
            const dm = d => d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' });
            const sameMonth = s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear();
            const startTxt = sameMonth ? s.toLocaleDateString('ar-EG', { day: 'numeric' }) : dm(s);
            return startTxt + ' – ' + dm(e) + ' ' + e.toLocaleDateString('ar-EG', { year: 'numeric' });
        }

        function setCalView(mode) {
            if (mode === state.calView) return;
            const todayStr = new Date().toISOString().split('T')[0];
            if (mode === 'week') {
                const monthPrefix = state.currentYear + '-' + String(state.currentMonth + 1).padStart(2, '0');
                const base = (state.selectedDay && state.selectedDay.startsWith(monthPrefix)) ? state.selectedDay
                           : (todayStr.startsWith(monthPrefix) ? todayStr : monthPrefix + '-01');
                state.weekStart = weekStartOf(base);
            } else {
                // نرجع للشهر اللي فيه أغلب أيام الأسبوع المعروض (اليوم الرابع = الثلاثاء)
                const mid = parseDateStr(addDaysStr(state.weekStart || weekStartOf(todayStr), 3));
                state.currentMonth = mid.getMonth();
                state.currentYear = mid.getFullYear();
                const prefix = state.currentYear + '-' + String(state.currentMonth + 1).padStart(2, '0');
                if (!state.selectedDay || !state.selectedDay.startsWith(prefix)) {
                    state.selectedDay = todayStr.startsWith(prefix) ? todayStr : null;
                }
            }
            state.calView = mode;
            try { localStorage.setItem('resta_cal_view', mode); } catch (e) {}
            render();
        }

        function changeWeek(delta) {
            if (!state.weekStart) state.weekStart = weekStartOf(new Date().toISOString().split('T')[0]);
            state.weekStart = addDaysStr(state.weekStart, 7 * delta);
            render();
        }

        function renderWeekViewHtml() {
            const todayStr = new Date().toISOString().split('T')[0];
            if (!state.weekStart) state.weekStart = weekStartOf(state.selectedDay || todayStr);
            const isAdm = state.currentUserEmail === ADMIN_EMAIL;
            const blocks = [];
            for (let i = 0; i < 7; i++) {
                const dateStr = addDaysStr(state.weekStart, i);
                const d = parseDateStr(dateStr);
                const dayName = d.toLocaleDateString('ar-EG', { weekday: 'long' });
                const dateLbl = d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' });
                const isToday = dateStr === todayStr;
                const isPast = isPastDateStr(dateStr);
                const bookings = state.bookings.filter(b => b.startDate === dateStr).sort((x, y) => {
                    if (!x.startTime) return -1;
                    if (!y.startTime) return 1;
                    return x.startTime.localeCompare(y.startTime);
                });
                const holds = tempHoldsOn(dateStr);
                const hasNote = !!getDayNote(dateStr);
                const canAdd = !isGuest() && (isAdm || !isPast);
                const addBtn = canAdd ? `
                    <button onclick="${_newBookingCall(dateStr)}" class="shrink-0 flex items-center gap-1 bg-[#6E1418] text-white text-xs font-black rounded-lg px-2.5 py-1.5 active:scale-95 transition-transform">
                        <span>حجز جديد</span>
                    </button>` : '';
                const isFreeDay = freeDaysModeOn() && isHallFreeOn(state.freeHallId, dateStr);
                const psBtn = canAdd ? `
                    <button onclick="openPhotoshootModal({date:'${dateStr}'})" title="فوتوسيشن" class="shrink-0 flex items-center bg-pink-50 text-pink-700 border border-pink-200 text-xs font-black rounded-lg px-2 py-1.5 active:scale-95 transition-transform">فوتوسيشن</button>` : '';
                const noteBtn = (isAdm && !hasNote) ? `
                    <button type="button" onclick="openDayNoteEditor('${dateStr}')" title="إضافة ملاحظة لهذا اليوم" class="shrink-0 text-xs px-2 py-1.5 rounded-lg bg-amber-50 border border-amber-200 active:scale-95 transition-transform">📌</button>` : '';
                const items = bookings.map(b => {
                    const hall = findHall(b.hallId) || { name: '' };
                    const time = b.startTime ? (b.startTime + (b.endTime ? ' – ' + b.endTime : '')) : 'طوال اليوم';
                    return `
                        <div onclick="showDayDetails('${dateStr}', '${b.id}')"
                             style="border-right:4px solid ${hallDotColor(b.hallId)};"
                             class="agenda-item flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-3 py-2 shadow-sm active:bg-slate-50">
                            <div class="min-w-0 flex-1">
                                <div class="text-sm font-black text-slate-800 truncate">${escapeHtml(calLabel(b))}</div>
                                ${b.eventType === 'photoshoot' ? '' : `<div class="text-[11px] font-bold text-slate-400 truncate">${hall.name}</div>`}
                            </div>
                            <div class="text-[11px] font-black text-slate-500 shrink-0" dir="ltr">${time}</div>
                        </div>`;
                }).join('');
                const holdItems = holds.map(t => tempAgendaItemHtml(t, dateStr)).join('');
                const thBtn = canAdd ? tempAddBtnHtml(dateStr, true) : '';
                const dayNum = d.toLocaleDateString('ar-EG', { day: 'numeric' });
                const monthName = d.toLocaleDateString('ar-EG', { month: 'long' });
                blocks.push(`
                    <div class="week-day ${isToday ? 'week-day-today' : ''} ${isPast ? 'past-day' : ''} ${isFreeDay ? 'week-day-free' : ''}" data-date="${dateStr}">
                        <div class="week-day-head flex items-center justify-between gap-2">
                            <div class="flex items-center gap-2.5 min-w-0">
                                <div class="week-day-num">${dayNum}</div>
                                <div class="min-w-0">
                                    <div class="text-sm font-black truncate ${isToday ? 'text-[#6E1418]' : 'text-slate-800'}">${dayName}${isToday ? ' <span class="text-[10px] font-black text-white bg-[#6E1418] rounded-md px-1.5 py-0.5 align-middle">اليوم</span>' : ''}</div>
                                    <div class="text-[11px] font-bold text-slate-500">${monthName} · ${tempCountLabel(bookings.length, holds.length)}${isFreeDay ? ' · <span class="week-free-pill">فاضية ✓</span>' : ''}</div>
                                </div>
                            </div>
                            <div class="flex items-center gap-1.5 shrink-0">${noteBtn}${psBtn}${thBtn}${addBtn}</div>
                        </div>
                        ${(bookings.length || holds.length || hasNote) ? `<div class="week-day-body">
                            ${dayNoteBoxHtml(dateStr, false)}
                            ${(bookings.length || holds.length) ? `<div class="flex flex-col gap-1.5">${items}${holdItems}</div>` : ''}
                        </div>` : ''}
                    </div>`);
            }
            return `<div class="week-view-wrapper"><div class="flex flex-col gap-3">${blocks.join('')}</div></div>`;
        }

        // ─── الأيام الفاضية لقاعة (موبايل فقط، عرض فقط — لا يكتب أي بيانات) ─────────
        // اليوم "فاضي" = لا يوجد أي حجز في القاعة دي في اليوم ده، وكل يوم لحجز المؤتمر متعدد الأيام يُعتبر محجوزًا
        // (لأن كل يوم له سجل). الأيام اللي عدّت تتجاهل. الفوتوسيشن مالوش قاعة فمايأثرش.
        function freeDaysModeOn() { return !!state.freeHallId && !!findHall(state.freeHallId); }
        function isHallFreeOn(hallId, dateStr) {
            if (isPastDateStr(dateStr)) return false;
            if (tempHoldBlocks(hallId, dateStr)) return false;
            return !state.bookings.some(b => b.hallId === hallId && b.startDate === dateStr);
        }
        function setFreeHall(id) {
            state.freeHallId = (state.freeHallId === id) ? null : id;
            render();
        }
        // أرقام يتبعها اسم القاعة لو الوضع شغال، عشان "حجز جديد" يختار القاعة تلقائيًا
        function _newBookingCall(dateStr) {
            return freeDaysModeOn() ? `openNewBookingForDate('${dateStr}','${state.freeHallId}')` : `openNewBookingForDate('${dateStr}')`;
        }
        function _freeRange() {
            if (isWeekMode()) {
                const from = state.weekStart || weekStartOf(new Date().toISOString().split('T')[0]);
                return { from, to: addDaysStr(from, 6), label: weekRangeLabel() };
            }
            const y = state.currentYear, m = state.currentMonth;
            const last = new Date(y, m + 1, 0).getDate();
            const p = y + '-' + String(m + 1).padStart(2, '0') + '-';
            return { from: p + '01', to: p + String(last).padStart(2, '0'),
                     label: new Date(y, m).toLocaleString('ar-EG', { month: 'long', year: 'numeric' }) };
        }
        function freeDaysList() {
            const r = _freeRange();
            const out = [];
            for (let d = r.from, n = 0; d <= r.to && n < 400; d = addDaysStr(d, 1), n++) {
                if (isHallFreeOn(state.freeHallId, d)) out.push(d);
            }
            return out;
        }
        function freeDaysText() {
            const hall = findHall(state.freeHallId);
            const r = _freeRange();
            const days = freeDaysList();
            if (!hall) return '';
            if (!days.length) return 'لا توجد أيام فاضية في ' + hall.name + ' خلال ' + r.label;
            return 'الأيام المتاحة في ' + hall.name + ' خلال ' + r.label + ':\n' +
                days.map(d => '• ' + parseDateStr(d).toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' })).join('\n');
        }
        function copyFreeDays() {
            const text = freeDaysText();
            if (!text) return;
            const ok = () => showToast('تم نسخ الأيام الفاضية، يمكنك لصقها في واتساب', 'success');
            const fallback = () => {
                try {
                    const ta = document.createElement('textarea');
                    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
                    document.body.appendChild(ta); ta.focus(); ta.select();
                    const done = document.execCommand('copy');
                    document.body.removeChild(ta);
                    if (done) ok(); else showToast('تعذّر نسخ النص على هذا المتصفح', 'error');
                } catch (e) { showToast('تعذّر نسخ النص على هذا المتصفح', 'error'); }
            };
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok).catch(fallback);
            else fallback();
        }
        // الموبايل: قائمة منسدلة صغيرة بجانب زر (شهر/أسبوع) بدل شرائح القاعات (توفير مساحة)
        function setFreeHallSel(id) {
            state.freeHallId = id ? id : null;
            render();
        }
        function renderFreeHallSelectHtml(idSuffix) {
            const opts = HALLS.map(h => `<option value="${escapeHtml(h.id)}" ${state.freeHallId === h.id ? 'selected' : ''}>${escapeHtml(h.name)}</option>`).join('');
            const on = !!state.freeHallId;
            return `<select id="freeHallSelect${idSuffix || ''}" onchange="setFreeHallSel(this.value)" aria-label="اختر القاعة لمعرفة الأيام المتاحة" class="free-hall-select ${on ? 'free-hall-select-on' : ''}">
                        <option value="">الأيام المتاحة</option>${opts}
                    </select>`;
        }
        function renderFreeDaysChipsHtml() {
            const chips = HALLS.map(h => {
                const on = state.freeHallId === h.id;
                return `<button type="button" onclick="setFreeHall('${h.id}')" class="free-chip ${on ? 'free-chip-on' : ''}">
                            <span class="free-chip-dot" style="background:${h.dot};"></span>${escapeHtml(h.name)}
                        </button>`;
            }).join('');
            return `<div class="free-chips-row hidden md:block md:mb-4">
                        <div class="text-[10px] md:text-2xl font-black text-slate-400 text-center mb-1 md:mb-2">اختر القاعة لمعرفة الأيام المتاحة</div>
                        <div class="flex flex-wrap justify-center gap-1">${chips}</div>
                    </div>`;
        }
        function renderFreeDaysSummaryHtml() {
            if (!freeDaysModeOn()) return '';
            const hall = findHall(state.freeHallId);
            const r = _freeRange();
            const days = freeDaysList();
            const chips = days.map(d => {
                const dt = parseDateStr(d);
                return `<span class="free-day-chip">${dt.toLocaleDateString('ar-EG', { weekday: 'short' })} ${dt.toLocaleDateString('ar-EG', { day: 'numeric' })}</span>`;
            }).join('');
            return `
                <div class="free-summary">
                    <div class="flex items-center justify-between gap-2 mb-1.5">
                        <div class="min-w-0">
                            <div class="text-xs font-black text-emerald-800 truncate">الأيام الفاضية في ${escapeHtml(hall.name)}</div>
                            <div class="text-[11px] font-bold text-slate-500 truncate">${r.label}${days.length ? ' · ' + days.length + ' يوم' : ''}</div>
                        </div>
                        ${days.length ? `<button type="button" onclick="copyFreeDays()" class="shrink-0 flex items-center gap-1 bg-white text-emerald-800 border border-emerald-300 text-[11px] font-black rounded-lg px-2.5 py-1.5 active:scale-95 transition-transform">
                            <i data-lucide="copy" class="w-3.5 h-3.5"></i><span>نسخ</span></button>` : ''}
                    </div>
                    ${days.length ? `<div class="flex flex-wrap gap-1">${chips}</div>` : '<div class="text-xs font-bold text-slate-500 py-1">لا توجد أيام فاضية في هذه الفترة</div>'}
                </div>`;
        }

        // ─── Calendar mobile: نقط + قائمة اليوم + سحب بين الشهور ─────────

        function isMobileCalendar() {
            return window.matchMedia('(max-width: 767px)').matches;
        }

        function renderDayAgendaHtml() {
            const dateStr = state.selectedDay;
            if (!dateStr) {
                return '<div class="text-center text-xs font-bold text-slate-400 py-4">اضغط على يوم لعرض حجوزاته</div>';
            }
            const bookings = state.bookings.filter(b => b.startDate === dateStr).sort((a, b) => {
                if (!a.startTime) return -1;
                if (!b.startTime) return 1;
                return a.startTime.localeCompare(b.startTime);
            });
            const holds = tempHoldsOn(dateStr);
            const _pd = new Date(dateStr + 'T00:00:00');
            const pretty = _pd.toLocaleDateString('ar-EG', { weekday: 'long' }) + ' ' + _pd.toLocaleDateString('ar-EG', { day: 'numeric' }) + '/' + _pd.toLocaleDateString('ar-EG', { month: 'numeric' });
            const canAdd = !isGuest() && (state.currentUserEmail === ADMIN_EMAIL || !isPastDateStr(dateStr));
            const addBtn = canAdd ? `
                <button onclick="${_newBookingCall(dateStr)}" class="shrink-0 flex items-center gap-1 bg-[#6E1418] text-white text-xs font-black rounded-lg px-2.5 py-1.5 active:scale-95 transition-transform">
                    <span>حجز جديد</span>
                </button>` : '';

            const psBtn = canAdd ? `
                <button onclick="openPhotoshootModal({date:'${dateStr}'})" title="فوتوسيشن" aria-label="فوتوسيشن" class="shrink-0 flex items-center gap-1 bg-pink-50 text-pink-700 border border-pink-200 text-xs font-black rounded-lg px-2.5 py-1.5 active:scale-95 transition-transform">
                    <span>فوتوسيشن</span>
                </button>` : '';

            const items = bookings.map(b => {
                const hall = findHall(b.hallId) || { name: '' };
                const isMyBooking = b.createdBy === state.currentUserEmail;
                const canDrag = !isGuest() && (state.currentUserEmail === ADMIN_EMAIL || isMyBooking);
                const time = b.startTime ? (b.startTime + (b.endTime ? ' – ' + b.endTime : '')) : 'طوال اليوم';
                return `
                    <div onclick="showDayDetails('${dateStr}', '${b.id}')"
                         style="border-right:4px solid ${hallDotColor(b.hallId)};"
                         class="agenda-item flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-3 py-2 shadow-sm active:bg-slate-50"
                         draggable="${canDrag}"
                         ondragstart="${canDrag ? `handleBookingDragStart(event, '${b.id}')` : ''}"
                         ondragend="${canDrag ? 'handleBookingDragEnd(event)' : ''}"
                         ontouchstart="${canDrag ? `handleBookingTouchStart(event, '${b.id}')` : ''}"
                         ontouchmove="${canDrag ? 'handleBookingTouchMove(event)' : ''}"
                         ontouchend="${canDrag ? 'handleBookingTouchEnd(event)' : ''}"
                         ontouchcancel="${canDrag ? 'handleBookingTouchCancel(event)' : ''}">
                        <div class="min-w-0 flex-1">
                            <div class="text-sm font-black text-slate-800 truncate">${escapeHtml(calLabel(b))}</div>
                            ${b.eventType === 'photoshoot' ? '' : `<div class="text-[11px] font-bold text-slate-400 truncate">${hall.name}</div>`}
                        </div>
                        <div class="text-[11px] font-black text-slate-500 shrink-0" dir="ltr">${time}</div>
                    </div>`;
            }).join('');

            const holdItems = holds.map(t => tempAgendaItemHtml(t, dateStr)).join('');
            const thBtn = canAdd ? tempAddBtnHtml(dateStr, true) : '';
            const body = (bookings.length || holds.length)
                ? `<div class="flex flex-col gap-1.5">${items}${holdItems}</div>`
                : `<div class="flex flex-col items-center gap-1 py-5 text-slate-400">
                        <i data-lucide="calendar-check" class="w-7 h-7 text-[#A88A45]/60"></i>
                        <div class="text-xs font-bold">لا توجد حجوزات في هذا اليوم</div>
                   </div>`;
            return `
                <div class="agenda-anim">
                    <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
                        <div class="min-w-fit">
                            <div class="text-sm font-black text-[#6E1418]">${pretty}</div>
                            ${(bookings.length || holds.length) ? `<div class="text-[11px] font-bold text-slate-400">${tempCountLabel(bookings.length, holds.length)}</div>` : ''}
                        </div>
                        <div class="flex items-center gap-1.5 shrink-0">${psBtn}${thBtn}${addBtn}</div>
                    </div>
                    ${dayNoteBoxHtml(dateStr, true)}
                    ${body}
                </div>`;
        }

        function selectCalendarDay(dateStr) {
            state.selectedDay = dateStr;
            document.querySelectorAll('.day-cell.selected-day').forEach(el => el.classList.remove('selected-day'));
            const cell = document.querySelector('.day-cell[data-date="' + dateStr + '"]');
            if (cell) cell.classList.add('selected-day');
            const box = document.getElementById('dayAgenda');
            if (box) {
                box.innerHTML = renderDayAgendaHtml();
                refreshIcons('dayAgenda');
            }
        }

        // سحب أفقي على الكاليندر (موبايل) للتنقل بين الشهور — السحب لليمين = الشهر التالي (نفس اتجاه سهم الشمال)
        (function initCalendarSwipe() {
            let sx = 0, sy = 0, tracking = false, animating = false;

            // أنيميشن: الشهر الحالي يخرج، وبعده الجديد يدخل من الاتجاه المعاكس
            function stepCal(next) { if (isWeekMode()) changeWeek(next ? 1 : -1); else changeMonth(next ? 1 : -1); }
            function swipeToMonth(next) {
                const w = document.querySelector('.calendar-scroll-wrapper, .week-view-wrapper');
                if (!w || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                    stepCal(next);
                    return;
                }
                animating = true;
                w.classList.add(next ? 'cal-out-right' : 'cal-out-left');
                setTimeout(function () {
                    stepCal(next);
                    const nw = document.querySelector('.calendar-scroll-wrapper, .week-view-wrapper');
                    if (nw) {
                        const cls = next ? 'cal-in-from-left' : 'cal-in-from-right';
                        nw.classList.add(cls);
                        nw.addEventListener('animationend', function () { nw.classList.remove(cls); }, { once: true });
                    }
                    animating = false;
                }, 130);
            }

            document.addEventListener('touchstart', function (e) {
                tracking = false;
                if (animating || !isMobileCalendar() || e.touches.length !== 1) return;
                if (!e.target.closest || !e.target.closest('.calendar-scroll-wrapper, .week-view-wrapper')) return;
                sx = e.touches[0].clientX;
                sy = e.touches[0].clientY;
                tracking = true;
            }, { passive: true });
            document.addEventListener('touchend', function (e) {
                if (!tracking) return;
                tracking = false;
                if (typeof touchDragActive !== 'undefined' && touchDragActive) return;
                const t = e.changedTouches[0];
                if (!t) return;
                const dx = t.clientX - sx, dy = t.clientY - sy;
                if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) swipeToMonth(dx > 0);
            }, { passive: true });
        })();

        // ─── نافذة الحجز على اللمس: الحقول لا تمسك اللمس إلا لما تتفعّل ───
        // السكرول اللي بيبدأ فوق حقل كتابة كان بيقف لحظة (المتصفح بيحاول يفهم: كتابة/تحريك مؤشر/سكرول).
        // الحل: على شاشات اللمس الحقل "شفاف للمس" (pointer-events:none في CSS) طول ما هو مش متفعّل،
        // والضغطة العادية بتتحوّل لـ focus على الحقل اللي تحت الإصبع، وبعدها الحقل يشتغل عادي.
        (function () {
            let coarse = false;
            try { coarse = window.matchMedia('(hover: none) and (pointer: coarse)').matches; } catch (e) {}
            if (!coarse) return;
            const SEL = 'input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="range"]):not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea';
            const MODALS = '#globalBookingModal, #quickCalcModal, #weddingSettingsModal, #setMenusModal, #coffeeBreaksModal, #hallsManageModal';
            document.addEventListener('click', function (e) {
                const modal = e.target && e.target.closest ? e.target.closest(MODALS) : null;
                if (!modal || modal.classList.contains('hidden')) return;
                if (e.target.closest && e.target.closest(SEL + ', button, select, a')) return;
                const x = e.clientX, y = e.clientY;
                const fields = modal.querySelectorAll(SEL);
                for (let i = 0; i < fields.length; i++) {
                    const f = fields[i];
                    if (f.disabled) continue;
                    const r = f.getBoundingClientRect();
                    if (!r.width || !r.height) continue;
                    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
                        f.classList.add('rs-field-live');
                        try { f.focus(); } catch (err) {}
                        try { if (/^(date|time|datetime-local|month|week)$/.test(f.type) && f.showPicker) f.showPicker(); } catch (err) {}
                        try { const n = (f.value || '').length; f.setSelectionRange(n, n); } catch (err) {}
                        return;
                    }
                }
            }, true);
            // أي تركيز (باللمس أو برمجياً زي إضافة صنف جديد) يفعّل الحقل، وفقدان التركيز يرجّعه شفاف
            document.addEventListener('focusin', function (e) {
                const t = e.target;
                if (t && t.matches && t.matches(SEL) && t.closest(MODALS)) t.classList.add('rs-field-live');
            });
            document.addEventListener('focusout', function (e) {
                const t = e.target;
                if (t && t.classList && t.classList.contains('rs-field-live')) t.classList.remove('rs-field-live');
            });
        })();

        function render() {
            const app = document.getElementById('app');
            app.innerHTML = `
                ${renderHeader()}
                <main class="max-w-7xl mx-auto p-2 md:px-8 md:pt-3 pb-16 md:pb-24 space-y-0">
                    ${renderDashboard()}
                </main>
            `;
            if(typeof lucide!=="undefined") refreshIcons('app');
            syncStickyOffsets();
        }
        // ارتفاع الهيدر وشريط الشهور (بيتغيروا بين موبايل وكمبيوتر) عشان تثبيت أسماء الأيام تحتهم
        function syncStickyOffsets() {
            try {
                const h = document.querySelector('header.glass-panel');
                if (!h) return;
                const nav = document.querySelector('.dash-cal-nav');
                const hh = Math.round(h.getBoundingClientRect().height);
                const nh = (nav && nav.offsetParent !== null) ? Math.round(nav.getBoundingClientRect().height) : 0;
                const st = document.documentElement.style;
                st.setProperty('--hdr-h', hh + 'px');
                st.setProperty('--nav-h', nh + 'px');
            } catch (e) {}
        }
        window.addEventListener('resize', syncStickyOffsets);
        window.addEventListener('load', function () { setTimeout(syncStickyOffsets, 300); });


        // ═════════ قوائم الهيدر المجمّعة (تصدير / سجلات / أدوات) + نافذة About ═════════
        function _hdrEntries() {
            const guest = isGuest(), admin = state.currentUserEmail === ADMIN_EMAIL;
            const exp = [{ action: 'exportToExcel()', icon: 'file-spreadsheet', bg: 'bg-emerald-50', color: 'text-emerald-600', label: 'تصدير (Excel)' }];
            if (admin) {
                exp.push({ action: 'exportFullBackup()', icon: 'database-backup', bg: 'bg-indigo-50', color: 'text-indigo-600', label: 'تصدير نسخة كاملة (شاملة الأرشيف)' });
                exp.push({ action: 'triggerImportBackup()', icon: 'hard-drive-upload', bg: 'bg-amber-50', color: 'text-amber-600', label: 'استيراد نسخة احتياطية' });
                exp.push({ action: '_maybeBackupReminder(true)', icon: 'bell-ring', bg: 'bg-indigo-50', color: 'text-indigo-600', label: 'تذكير النسخة الاحتياطية' });
            }
            const rec = [];
            rec.push({ action: 'toggleBookingsListModal()', icon: 'list-video', bg: 'bg-slate-100', color: 'text-slate-600', label: 'الحجوزات القادمة' });
            rec.push({ action: 'openTempModal({all:true})', icon: 'hourglass', bg: 'bg-amber-50', color: 'text-amber-600', label: 'الحجوزات المؤقتة' });
            rec.push({ action: 'toggleDeletedBookingsModal()', icon: 'trash-2', bg: 'bg-red-50', color: 'text-red-600', label: 'الحجوزات المحذوفة' });
            rec.push({ action: 'toggleEditedBookingsModal()', icon: 'history', bg: 'bg-amber-50', color: 'text-amber-600', label: 'سجل التعديلات' });
            rec.push({ action: 'toggleArchiveModal()', icon: 'archive', bg: 'bg-amber-50', color: 'text-[#A88A45]', label: 'الأرشيف' });
            const tools = [];
            if (!guest) tools.push({ action: 'openTempHoldEditor()', icon: 'hourglass', bg: 'bg-amber-50', color: 'text-amber-600', label: 'حجز مؤقت جديد' });
            if (!guest) tools.push({ action: 'toggleQuickCalcModal()', icon: 'gem', bg: 'bg-pink-50', color: 'text-[#6E1418]', label: 'حاسبة باقة فرح سريعة' });
            if (admin) {
                tools.push({ action: 'toggleHallsManageModal()', icon: 'building-2', bg: 'bg-pink-50', color: 'text-[#6E1418]', label: 'إدارة القاعات' });
                tools.push({ action: 'toggleWeddingSettingsModal()', icon: 'settings-2', bg: 'bg-pink-50', color: 'text-[#6E1418]', label: 'إعدادات باقات الأفراح' });
                tools.push({ action: 'toggleSetMenusModal()', icon: 'clipboard-list', bg: 'bg-pink-50', color: 'text-[#6E1418]', label: 'إعدادات Set Menus (مناسبات ومؤتمرات)' });
                tools.push({ action: 'toggleCoffeeBreaksModal()', icon: 'coffee', bg: 'bg-pink-50', color: 'text-[#6E1418]', label: 'إعدادات Coffee Breaks' });
                tools.push({ action: 'toggleFinanceStatsModal()', icon: 'bar-chart-3', bg: 'bg-pink-50', color: 'text-[#6E1418]', label: 'الإحصائيات المالية' });
            }
            return { exp, rec, tools };
        }

        function _hdrItemHtml(e) {
            return `<button onclick="closeHdrMenus(); ${e.action}"><span class="w-8 h-8 rounded-lg ${e.bg} flex items-center justify-center shrink-0"><i data-lucide="${e.icon}" class="w-4 h-4 ${e.color}"></i></span>${e.label}</button>`;
        }

        // مجموعة سطح المكتب: عنصر واحد = زر مباشر، أكثر = أيقونة بقائمة منسدلة
        function _hdrGroupHtml(id, icon, title, entries) {
            if (!entries.length) return '';
            const btnCls = 'p-2 sm:p-2.5 text-slate-500 hover:text-[#6E1418] hover:bg-slate-100 rounded-xl transition-all shrink-0';
            if (entries.length === 1) {
                const e = entries[0];
                return `<button onclick="closeHdrMenus(); ${e.action}" class="hidden sm:inline-block ${btnCls}" title="${e.label}"><i data-lucide="${e.icon}" class="w-5 h-5"></i></button>`;
            }
            return `<div class="relative shrink-0 hidden sm:block hdr-dd" id="${id}Container">
                <button onclick="toggleHdrMenu('${id}', event)" class="${btnCls}" title="${title}"><i data-lucide="${icon}" class="w-5 h-5"></i></button>
                <div id="${id}" class="sync-dropdown hidden border border-slate-100">${entries.map(_hdrItemHtml).join('')}</div>
            </div>`;
        }

        function _hdrDesktopGroupsHtml() {
            const m = _hdrEntries();
            return _hdrGroupHtml('hdrExportMenu', 'download', 'تصدير ونسخ احتياطي', m.exp)
                 + _hdrGroupHtml('hdrRecordsMenu', 'folder-open', 'السجلات والأرشيف', m.rec)
                 + _hdrGroupHtml('hdrToolsMenu', 'wrench', 'الأدوات والإدارة', m.tools);
        }

        function _hdrMobileMenuHtml() {
            const m = _hdrEntries();
            // عنوان قابل للفتح (أكورديون). لو المجموعة فيها عنصر واحد بس يظهر كزر مباشر.
            const acc = (key, icon, title, arr) => {
                if (!arr.length) return '';
                if (arr.length === 1) return _hdrItemHtml(arr[0]);
                return `<button type="button" class="hdr-acc-head" data-acc="${key}" onclick="toggleHdrAcc('${key}', event)">
                        <span class="flex items-center gap-2"><i data-lucide="${icon}" class="w-4 h-4"></i>${title}</span>
                        <i data-lucide="chevron-down" class="w-4 h-4 hdr-acc-chev"></i>
                    </button>
                    <div class="hdr-acc-body hidden" id="hdrAcc_${key}">${arr.map(_hdrItemHtml).join('')}</div>`;
            };
            const theme = { action: 'toggleTheme()', icon: isDarkMode() ? 'sun' : 'moon', bg: 'bg-slate-100', color: 'text-slate-600', label: isDarkMode() ? 'الوضع الفاتح' : 'الوضع الداكن' };
            const about = { action: 'toggleAboutModal()', icon: 'info', bg: 'bg-blue-50', color: 'text-blue-600', label: 'عن التطبيق / About' };
            // البصمة: نفس شرط ظهورها في الهيدر، وعلى الموبايل مكانها هنا تحت الوضع الداكن
            const bioOn = (window.PublicKeyCredential || hasAndroidBiometricBridge()) && !_isDesktopBrowser() && state.currentUserEmail !== GUEST_EMAIL;
            const bioReg = bioOn && isBiometricRegisteredForCurrentUser();
            const bio = bioOn ? { action: 'toggleBiometricForCurrentUser()', icon: 'fingerprint', bg: bioReg ? 'bg-red-50' : 'bg-slate-100', color: bioReg ? 'text-[#6E1418]' : 'text-slate-600', label: bioReg ? 'إلغاء الدخول بالبصمة' : 'تفعيل الدخول بالبصمة' } : null;
            const games = [
                { url: 'https://salamam-art.github.io/RESTA-FB/games/pong.html', icon: 'circle-dot', bg: 'bg-blue-50', color: 'text-blue-600', label: 'Pong' },
                { url: 'https://salamam-art.github.io/RESTA-FB/games/snake.html', icon: 'dot', bg: 'bg-green-50', color: 'text-green-600', label: 'Snake' },
                { url: 'https://salamam-art.github.io/RESTA-FB/games/space-invaders.html', icon: 'rocket', bg: 'bg-purple-50', color: 'text-purple-600', label: 'Space Invaders' },
                { url: 'https://salamam-art.github.io/RESTA-FB/games/solitaire.html', icon: 'spade', bg: 'bg-red-50', color: 'text-red-600', label: 'Solitaire' },
                { url: 'https://salamam-art.github.io/RESTA-FB/games/Arkanoid.html', icon: 'brick-wall', bg: 'bg-orange-50', color: 'text-orange-600', label: 'Arkanoid' },
                { url: 'https://salamam-art.github.io/RESTA-FB/games/Pac-Man.html', icon: 'ghost', bg: 'bg-yellow-50', color: 'text-yellow-600', label: 'Pac-Man' },
                { url: 'https://salamam-art.github.io/RESTA-FB/games/Tetris.html', icon: 'blocks', bg: 'bg-cyan-50', color: 'text-cyan-600', label: 'Tetris' },
                { url: 'https://salamam-art.github.io/RESTA-FB/games/roadrush.html', icon: 'car', bg: 'bg-slate-100', color: 'text-slate-600', label: 'Road Rush' }
            ];
            const gamesHtml = `<button type="button" class="hdr-acc-head" data-acc="games" onclick="toggleHdrAcc('games', event)">
                        <span class="flex items-center gap-2"><i data-lucide="gamepad-2" class="w-4 h-4"></i>الألعاب</span>
                        <i data-lucide="chevron-down" class="w-4 h-4 hdr-acc-chev"></i>
                    </button>
                    <div class="hdr-acc-body hidden" id="hdrAcc_games">${games.map(g => `<a href="${g.url}" target="_blank" rel="noopener" onclick="closeHdrMenus()"><span class="w-8 h-8 rounded-lg ${g.bg} flex items-center justify-center shrink-0"><i data-lucide="${g.icon}" class="w-4 h-4 ${g.color}"></i></span>${g.label}</a>`).join('')}</div>`;
            // محتويات Set Menus وباقات الأفراح: على الموبايل مكانهم هنا بدل أيقونات الهيدر
            const mvSet = { action: "toggleMenuViewer('set')", icon: 'utensils-crossed', bg: 'bg-amber-50', color: 'text-amber-600', label: 'Set Menus' };
            const mvWed = { action: "toggleMenuViewer('wedding')", icon: 'cake', bg: 'bg-pink-50', color: 'text-[#6E1418]', label: 'باقات الأفراح' };
            const mvGh = { action: "toggleMenuViewer('greenhouse')", icon: 'leaf', bg: 'bg-emerald-50', color: 'text-emerald-600', label: 'الألاكارت' };
            const mvBev = { action: "toggleMenuViewer('beverage')", icon: 'wine', bg: 'bg-rose-50', color: 'text-rose-600', label: 'المشروبات' };
            return acc('export', 'download', 'تصدير ونسخ احتياطي', m.exp)
                 + acc('records', 'folder-open', 'السجلات والأرشيف', m.rec)
                 + acc('tools', 'wrench', 'الأدوات والإدارة', m.tools)
                 + acc('menus', 'utensils-crossed', 'منيوهات', [mvSet, mvWed, mvGh, mvBev])
                 + gamesHtml
                 + _hdrItemHtml(theme) + (bio ? _hdrItemHtml(bio) : '') + _hdrItemHtml(about);
        }

        // فتح عنوان واحد فقط في كل مرة (قائمة الموبايل)
        function toggleHdrAcc(key, e) {
            if (e) e.stopPropagation();
            const body = document.getElementById('hdrAcc_' + key);
            if (!body) return;
            const willOpen = body.classList.contains('hidden');
            _hdrCollapseAcc();
            if (willOpen) {
                body.classList.remove('hidden');
                const head = document.querySelector('#moreMenuDropdown .hdr-acc-head[data-acc="' + key + '"]');
                if (head) head.classList.add('open');
            }
        }
        function _hdrCollapseAcc() {
            document.querySelectorAll('#moreMenuDropdown .hdr-acc-body').forEach(x => x.classList.add('hidden'));
            document.querySelectorAll('#moreMenuDropdown .hdr-acc-head').forEach(x => x.classList.remove('open'));
        }

        function closeHdrMenus() {
            document.querySelectorAll('.hdr-dd .sync-dropdown').forEach(d => d.classList.add('hidden'));
            _hdrCollapseAcc();
        }
        function toggleHdrMenu(id, e) {
            if (e) e.stopPropagation();
            const dd = document.getElementById(id);
            if (!dd) return;
            const wasHidden = dd.classList.contains('hidden');
            if (!wasHidden && _hdrHoverMode()) return;   // فتحت بالـ hover: الضغط يسيبها مفتوحة
            closeHdrMenus();
            if (wasHidden) dd.classList.remove('hidden');
        }

        // ─── الكمبيوتر فقط: فتح القوائم المنسدلة بمرور الماوس بدون ضغط ───
        function _hdrHoverMode() {
            return window.innerWidth >= 640 && window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
        }
        (function () {
            let closeTimer = null;
            document.addEventListener('mouseenter', function (e) {
                if (!_hdrHoverMode() || !e.target || !e.target.closest) return;
                const c = e.target.closest('.hdr-dd');
                if (!c) return;
                clearTimeout(closeTimer);
                const dd = c.querySelector('.sync-dropdown');
                if (dd && dd.classList.contains('hidden')) {
                    closeHdrMenus();
                    dd.classList.remove('hidden');
                }
            }, true);
            document.addEventListener('mouseleave', function (e) {
                if (!_hdrHoverMode() || !e.target || !e.target.classList || !e.target.classList.contains('hdr-dd')) return;
                const c = e.target;
                clearTimeout(closeTimer);
                closeTimer = setTimeout(function () {
                    if (c.matches(':hover')) return;
                    const dd = c.querySelector('.sync-dropdown');
                    if (dd) dd.classList.add('hidden');
                }, 280);   // مهلة صغيرة عشان الماوس يعدّي الفراغ بين الأيقونة والقائمة
            }, true);
        })();
        document.addEventListener('click', function (e) {
            document.querySelectorAll('.hdr-dd').forEach(c => {
                if (!c.contains(e.target)) { const d = c.querySelector('.sync-dropdown'); if (d) d.classList.add('hidden'); }
            });
            if (!document.getElementById('moreMenuContainer')?.contains(e.target)) _hdrCollapseAcc();
        });
        document.addEventListener('keydown', function (e) {
            if (e.key !== 'Escape') return;
            closeHdrMenus();
            const am = document.getElementById('aboutAppModal');
            if (am && !am.classList.contains('hidden')) am.classList.add('hidden');
        });

        // ─── About: بيانات المصمم + ملف شرح المميزات (TXT) ───
        const ABOUT_DESIGNER = { name: 'Mohamed Salama', email: 'salama.m@gmail.com', phone: '01223719900', phoneIntl: '+201223719900' };
        const ABOUT_TXT_CONTENT = [
"==================================================",
"  Resta Events Booking — شرح التطبيق وطريقة العمل",
"==================================================",
"",
"رقم الإصدار: __VERSION__",
"تصميم وتطوير: Mohamed Salama",
"البريد الإلكتروني: __EMAIL__",
"رقم التليفون: 01223719900",
"",
"--------------------------------------------------",
"أولاً: نبذة عن التطبيق",
"--------------------------------------------------",
"تطبيق لإدارة حجوزات القاعات والمناسبات (أفراح، مناسبات، فوتوسيشن)",
"في فندق ريستا بورسعيد. يعرض الحجوزات على تقويم لكل قاعة، ويتابع",
"التفاصيل والمدفوعات والتنبيهات، ويزامن البيانات بين كل المستخدمين",
"لحظياً عبر السحابة.",
"",
"--------------------------------------------------",
"ثانياً: المميزات",
"--------------------------------------------------",
"1) تقويم الحجوزات",
"   - تقويم لكل قاعة ولوحة رئيسية تجمع كل القاعات.",
"   - الضغط على أي يوم: إضافة حجز جديد لو اليوم فاضي، أو عرض حجوزات اليوم.",
"   - الأيام المنصرمة مغلقة أمام الحجز الجديد، والتعديل/الحذف/النقل عليها",
"     للأدمن فقط.",
"   - على الموبايل: عرض شهري أو أسبوعي (من السبت إلى الجمعة) بزر تبديل،",
"     والتنقل بين الأشهر/الأسابيع بالسحب على الشاشة.",
"   - المؤتمر متعدد الأيام يُسجَّل كحجز منفصل لكل يوم.",
"",
"2) الأيام الفاضية",
"   - اختر القاعة من أعلى التقويم (اختر القاعة لمعرفة الأيام المتاحة)",
"     فتُظهر الأيام الفاضية القادمة فقط، والأيام المحجوزة والمنصرمة تُتجاهل.",
"   - ملخص صغير تحت التقويم بعنوان \"الأيام الفاضية\" يمكن نسخه ومشاركته.",
"   - الضغط على يوم فاضي يفتح حجزاً جديداً بالقاعة المختارة.",
"   - متاحة على الكمبيوتر والموبايل.",
"",
"3) أنواع الحجوزات",
"   - حجز عادي / مناسبات: بيانات العميل، القائمة (المنيو)، المعدات، الدفعات.",
"   - حجز فرح: باقات الأفراح، قائمة الطعام، الإضافات، والدفعات.",
"   - فوتوسيشن: بدون قاعة، ويسمح بأكثر من حجز في اليوم نفسه، وغرفة تجهيز.",
"   - إرفاق صور وروابط بالحجز، وفتح واتساب العميل بضغطة.",
"   - واتساب الموردين من داخل الحجز (للأدمن).",
"   - إخفاء تفاصيل حجز عن غير الأدمن (يظهر لهم اسم القاعة والاسم فقط).",
"",
"4) إدارة الحجز",
"   - تعديل الحجز، حذفه، ونسخه لحجز جديد.",
"   - نقل الحجز لتاريخ آخر بالسحب والإفلات مع التراجع (Undo) والإعادة (Redo).",
"   - طباعة حجز واحد، أو الحجوزات القادمة، أو حجوزات فترة زمنية محددة.",
"",
"5) الملاحظات",
"   - ملاحظة اليوم: يكتبها الأدمن ويراها الجميع على اليوم.",
"   - ملاحظة الأدمن الخاصة على الحجز: نص حر (سطر أو أكثر) يراه الأدمن فقط،",
"     ولا يرسل أي إشعار بها، وتُحذف مع الحجز، وتظهر في التصدير والأرشيف.",
"",
"6) الإشعارات",
"   - إشعارات بالتغييرات على الحجوزات (جرس الإشعارات). الرقم فوق الجرس بيعدّ الإشعارات الجديدة بس، وبيتصفّر لما تفتح الجرس، والإشعارات القديمة تفضل في القايمة لحد ما تمسحها.",
"",
"7) السجلات والأرشيف",
"   - الحجوزات المحذوفة: عرض بيانات الحجز ومن حذفه ومتى.",
"   - سجل التعديلات: متابعة من عدّل ماذا.",
"   - الأرشيف الشهري: عرض الأشهر المؤرشفة وطباعتها.",
"",
"8) الحاسبة والإحصائيات",
"   - حاسبة باقة فرح سريعة لحساب تكلفة الباقة بسرعة.",
"   - أربع أيقونات في الشريط العلوي لعرض محتويات الـ Set Menus (والكوفي بريك) ومحتويات باقات الأفراح بأسعارها ومنيو الألاكارت وقائمة المشروبات — للقراءة فقط ومتاحة لجميع المستخدمين (على الموبايل داخل قائمة ⋮ ← منيوهات). منيو الألاكارت فيه بحث، والأسعار شاملة الخدمة والضريبة.",
"   - في حجز المناسبات الأخرى: داخل المنيو الحر زرين \"اختيار من الألاكارت\" و\"اختيار من المشروبات\" لاختيار الأصناف والعدد؛ تظهر كبند منفصل (سعر الصنف × العدد) بجانب سعر الفرد، وتدخل في إجمالي المنيو والمناسبة والطباعة. السعر بيتحفظ وقت الاختيار.",
"   - إحصائيات الحجوزات لكل القاعات، والإحصائيات المالية (للأدمن).",
"",
"9) التصدير والنسخ الاحتياطي",
"   - تصدير الحجوزات إلى ملف Excel منسّق.",
"   - نسخة كاملة (JSON) تشمل الأرشيف والملاحظات، واستيراد نسخة (للأدمن).",
"   - تذكير النسخة الاحتياطية (للأدمن): لما تعدّي المدة من آخر نسخة كاملة (الافتراضي أسبوع) تظهر نافذة عند فتح التطبيق فيها «تصدير الآن» و«ذكّرني بعدين»، وتقدر تغيّر المدة أو توقف التذكير من نفس النافذة أو من قايمة التصدير.",
"",
"10) إدارة النظام (للأدمن)",
"   - إدارة القاعات (الأسماء والألوان)، وإعدادات باقات الأفراح.",
"   - إدارة المستخدمين، ومعرفة المتصلين الآن، وسجلات الجلسات، مع نوع الجهاز لكل جلسة (📱 تطبيق / 📱 موبايل / 💻 كمبيوتر)، وإمكانية حذف سجلات محددة أو حذف الكل من سجل الدخول. الجلسات الخاملة أكتر من 12 ساعة بتتخبّى تلقائيًا من قايمة المتصلين، وزرار «مسح الخاملة» بيمسح الجلسات الخاملة أكتر من ساعة. وجنب كل حساب متصل بيظهر وصف جهازه (المتصفح والنظام، أو موديل الموبايل لو متاح)، ولو الحساب فاتح من أكتر من جهاز بتظهر كلها مجمّعة. نفس الوصف بيتسجل كمان في سجل الدخول (عمود الجهاز).",
"   - في شاشة تسجيل الدخول: أيقونة العين ظاهرة دايمًا جنب كلمة المرور، ومعاها خانة «إظهار كلمة المرور» تحت الحقل.",
"",
"11) الأمان والدخول",
"   - تسجيل دخول بالبريد وكلمة المرور.",
"   - دخول بالبصمة على الموبايل.",
"   - وضع الزائر: عرض فقط بدون تعديل.",
"",
"12) أخرى",
"   - وضع داكن / فاتح.",
"   - تعمل على الكمبيوتر والموبايل.",
"   - رقم الإصدار الشغال يظهر في أيقونة (i).",
"",
"--------------------------------------------------",
"ثالثاً: الصلاحيات",
"--------------------------------------------------",
"أ) الأدمن",
"   - كل ما يستطيعه المستخدم، بدون قيود على الأيام المنصرمة.",
"   - تعديل/حذف/نقل/نسخ أي حجز، ونسخ كل أنواع الحجوزات.",
"   - رؤية تفاصيل الحجوزات المخفية، وإضافات الأفراح، وواتساب الموردين،",
"     والمقدمات والمتبقي في الحجوزات الأخرى.",
"   - ملاحظات الأدمن الخاصة على الحجوزات وملاحظات الأيام.",
"   - تعديل أسعار الباقة والإضافات في الحاسبة وحجز الفرح.",
"   - إدارة القاعات وباقات الأفراح والمستخدمين والمتصلين الآن.",
"   - الإحصائيات المالية، والنسخة الكاملة واستيرادها.",
"   - أرشفة الأشهر واستعادتها وحذفها نهائياً، وحذف سجلات الحجوزات المحذوفة.",
"",
"ب) المستخدم المسجّل",
"   - إضافة حجوزات جديدة (في الأيام غير المنصرمة).",
"   - تعديل وحذف ونقل حجوزاته هو فقط قبل موعدها، ونسخ الحجز العادي.",
"   - التراجع والإعادة، الطباعة، الحاسبة (الأسعار للقراءة فقط).",
"   - الإشعارات، والأيام الفاضية، وملاحظات الأيام (قراءة)، ومحتويات الـ Set Menus وباقات الأفراح بأسعارها ومنيو الألاكارت وقائمة المشروبات.",
"   - عرض المحذوفات وسجل التعديلات والأرشيف، وتصدير Excel.",
"   - لا يرى ملاحظات الأدمن الخاصة ولا التفاصيل المالية الخاصة بالأدمن.",
"",
"ج) الزائر",
"   - عرض التقويم والحجوزات والأيام الفاضية والإحصائيات فقط.",
"   - تفاصيل الحجوزات المخفية لا تظهر له (القاعة والاسم فقط).",
"   - عرض المحذوفات وسجل التعديلات والأرشيف، وتصدير Excel.",
"   - يُطلب منه إدخال اسمه عند الدخول، ويرى الإشعارات.",
"   - لا إضافة ولا تعديل ولا حذف ولا نقل، ولا محادثات ولا حاسبة.",
"",
"--------------------------------------------------",
"رابعاً: طريقة التصفح",
"--------------------------------------------------",
"1) الصفحة الرئيسية تعرض لوحة كل القاعات، واختيار قاعة يعرض تقويمها.",
"2) التنقل بين الأشهر بأزرار السابق/التالي، وعلى الموبايل بالسحب.",
"3) على الموبايل زر التبديل بين عرض الشهر وعرض الأسبوع.",
"4) اضغط على أي يوم لعرض حجوزاته أو إضافة حجز لو كان فاضياً.",
"5) لمعرفة الأيام المتاحة اختر قاعة من شريط الأيام الفاضية.",
"6) أيقونات الهيدر: الجرس للإشعارات، والمزامنة، و(i).",
"7) قوائم الهيدر: التصدير والنسخ، السجلات والأرشيف، الأدوات والإدارة،",
"   وعلى الموبايل كلها داخل قائمة ⋮ مقسّمة بعناوين.",
"",
"--------------------------------------------------",
"خامساً: طريقة العمل",
"--------------------------------------------------",
"1) سجّل الدخول ببريدك وكلمة المرور (أو بالبصمة، أو كزائر للعرض فقط).",
"2) من الصفحة الرئيسية اختر القاعة لعرض تقويمها.",
"3) اضغط على اليوم المطلوب لإضافة حجز جديد، أو لعرض حجوزات ذلك اليوم.",
"4) املأ بيانات الحجز واحفظ. رسالة \"تم إضافة/تعديل/نقل/حذف حجز\" لا تظهر إلا بعد تأكيد الحفظ على السيرفر (✓)، وإن تأخر التأكيد تظهر رسالة تحذير بأن الحجز محفوظ على جهازك فقط وسيُرفع تلقائياً. تصل التغييرات لباقي المستخدمين تلقائياً.",
"5) لنقل حجز: اسحبه إلى اليوم الجديد، ويمكنك التراجع من أزرار الهيدر.",
"6) في نهاية الشهر يؤرشف الأدمن الشهر من نافذة الأرشيف ويصدّر نسخة احتياطية.",
"7) من أيقونة (i) تجد رقم الإصدار وبيانات المصمم وهذا الملف.",
"",
"",
"",
"==================================================",
"  Resta Events Booking — Features & How It Works",
"==================================================",
"",
"Version: __VERSION__",
"Designed & developed by: Mohamed Salama",
"Email: __EMAIL__",
"Phone: 01223719900",
"",
"--------------------------------------------------",
"1. About the app",
"--------------------------------------------------",
"A booking management system for halls and events (weddings, events,",
"photoshoots) at Resta Port Said Hotel. It shows bookings on a calendar",
"per hall, tracks details, payments and alerts, and syncs data between",
"all users in real time through the cloud.",
"",
"--------------------------------------------------",
"2. Features",
"--------------------------------------------------",
"1) Booking calendar",
"   - A calendar per hall plus a main dashboard covering all halls.",
"   - Click a day: add a new booking if it is empty, or view that day's bookings.",
"   - Past days are closed to new bookings; editing, deleting or moving",
"     bookings on them is admin-only.",
"   - On mobile: month or week view (Saturday to Friday) with a toggle",
"     button, and swiping to move between months/weeks.",
"   - A multi-day conference is entered as a separate booking per day.",
"",
"2) Free days",
"   - Choose a hall above the calendar (choose a hall to see available days)",
"     to highlight its upcoming free days; booked and past days are ignored.",
"   - A small \"Free days\" summary under the calendar can be copied and shared.",
"   - Tapping a free day opens a new booking with that hall selected.",
"   - Available on desktop and mobile.",
"",
"3) Booking types",
"   - Regular / events: client info, menu, equipment, payments.",
"   - Wedding: wedding packages, menu, extras and payments.",
"   - Photoshoot: no hall needed, several bookings per day allowed, prep room.",
"   - Attach images and links to a booking; open the client's WhatsApp in one tap.",
"   - Vendor WhatsApp from inside the booking (admin).",
"   - Hide a booking's details from non-admins (they only see hall and name).",
"",
"4) Managing bookings",
"   - Edit, delete and copy a booking into a new one.",
"   - Move a booking to another date by drag and drop, with Undo / Redo.",
"   - Print a single booking, the upcoming bookings, or a chosen date range.",
"",
"5) Notes",
"   - Day note: written by the admin, visible to everyone on that day.",
"   - Private admin note on a booking: free text (one or more lines) seen",
"     by the admin only, never sent in notifications, deleted with the",
"     booking, and included in the export and archive.",
"",
"6) Notifications",
"   - Notifications about changes to bookings (bell icon). The number on the bell counts only new notifications and resets when you open the bell; older ones stay in the list until you clear them.",
"",
"7) Records and archive",
"   - Deleted bookings: view the booking, who deleted it and when.",
"   - Edit history: see who changed what.",
"   - Monthly archive: browse archived months and print them.",
"",
"8) Calculator and statistics",
"   - Quick wedding package calculator.",
"   - Two top-bar icons show the contents of the Set Menus (and Coffee Breaks) and of the wedding packages with prices — read-only, available to all users including visitors.",
"   - Booking statistics for all halls, and financial statistics (admin).",
"",
"9) Export and backup",
"   - Export bookings to a formatted Excel file.",
"   - Full JSON backup including the archive and notes, and import (admin).",
"",
"10) System management (admin)",
"   - Manage halls (names and colors) and wedding package settings.",
"   - Manage users, see who is online, and view session logs, including each session's device type (📱 app / 📱 mobile / 💻 desktop), and the ability to delete selected login records or all of them. Sessions idle for over 12 hours are hidden automatically from the online list, and the 'Clear idle' button removes sessions idle for over an hour. Next to each online account you also see its device description (browser and OS, or the phone model when available); an account open on several devices shows them all, grouped. The same description is also saved in the session log (device column).",
"   - On the login screen: an always-visible eye icon next to the password field, plus a 'Show password' checkbox under it.",
"",
"11) Security and login",
"   - Email and password login.",
"   - Biometric (fingerprint) login on mobile.",
"   - Guest mode: view only, no editing.",
"",
"12) Other",
"   - Dark / light mode.",
"   - Works on desktop and mobile.",
"   - The running version number is shown under the (i) icon.",
"",
"--------------------------------------------------",
"3. Permissions",
"--------------------------------------------------",
"A) Admin",
"   - Everything a user can do, with no limits on past days.",
"   - Edit / delete / move / copy any booking, and copy every booking type.",
"   - See hidden booking details, wedding extras, vendor WhatsApp, and the",
"     advance/remaining amounts of other events.",
"   - Private booking notes and day notes.",
"   - Edit package and extras prices in the calculator and wedding bookings.",
"   - Manage halls, wedding packages, users and who is online.",
"   - Financial statistics, full backup and import.",
"   - Backup reminder (admin): once the set period passes since the last full backup (default one week), a window appears on opening the app with 'Export now' and 'Remind me later'; you can change the period or turn it off from the same window or from the export menu.",
"   - Archive months, restore them or delete them permanently, and remove",
"     deleted-booking records.",
"",
"B) Registered user",
"   - Add new bookings (on days that are not past).",
"   - Edit, delete and move only their own bookings before their date,",
"     and copy regular bookings.",
"   - Undo / redo, printing, calculator (prices are read-only).",
"   - Notifications, free days, reading day notes, and the Set Menus and wedding package contents with prices.",
"   - View deleted bookings, edit history and archive, and export to Excel.",
"   - Cannot see private admin notes or the admin-only financial details.",
"",
"C) Guest",
"   - View the calendar, bookings, free days and statistics only.",
"   - Hidden booking details are not shown (hall and name only).",
"   - View deleted bookings, edit history and archive, and export to Excel.",
"   - Asked for a name on entry, and sees notifications.",
"   - No adding, editing, deleting or moving; no calculator.",
"",
"--------------------------------------------------",
"4. How to browse",
"--------------------------------------------------",
"1) The home page shows the dashboard for all halls; pick a hall for its calendar.",
"2) Move between months with the previous/next buttons, or by swiping on mobile.",
"3) On mobile, a toggle switches between month view and week view.",
"4) Tap a day to see its bookings, or to add one if it is empty.",
"5) To find available days, pick a hall from the free-days bar.",
"6) Header icons: bell for notifications, sync, and (i).",
"7) Header menus: Export & backup, Records & archive, Tools & management;",
"   on mobile everything lives in the ⋮ menu, split under section titles.",
"",
"--------------------------------------------------",
"5. How to use",
"--------------------------------------------------",
"1) Sign in with your email and password (or fingerprint, or as a guest to view only).",
"2) From the home page choose a hall to see its calendar.",
"3) Click the day you want to add a new booking or view that day's bookings.",
"4) Fill in the booking details and save. The \"booking added/updated/moved/deleted\" message appears only after the server confirms the save (✓); if confirmation is delayed, a warning says the booking is stored on your device only and will upload automatically. Changes reach other users automatically.",
"5) To move a booking, drag it to the new day; use Undo/Redo in the header if needed.",
"6) At month end the admin archives it from the Archive window and exports a backup.",
"7) The (i) icon shows the version number, the designer's details and this file.",
""
].join("\n");

        function ensureAboutModal() {
            let m = document.getElementById('aboutAppModal');
            if (m) return m;
            m = document.createElement('div');
            m.id = 'aboutAppModal';
            m.className = 'hidden fixed inset-0 z-[80] flex items-center justify-center p-4 modal-backdrop animate-fade-in';
            m.onclick = function (ev) { if (ev.target === m) m.classList.add('hidden'); };
            m.innerHTML = `
                <div class="bg-white rounded-3xl shadow-2xl w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden">
                    <div class="bg-gradient-to-br from-[#6E1418] to-[#8a1c22] text-white p-5 flex items-center justify-between">
                        <div class="flex items-center gap-3">
                            <div class="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center overflow-hidden"><img src="001.png" alt="Resta" class="w-full h-full object-contain p-0.5" onerror="this.style.display='none'; this.nextElementSibling.classList.remove('hidden');"><i data-lucide="info" class="w-5 h-5 text-[#A88A45] hidden"></i></div>
                            <div>
                                <h3 class="font-black text-lg leading-tight">عن التطبيق</h3>
                                <p class="text-xs text-white/70 font-bold">About</p>
                            </div>
                        </div>
                        <button onclick="toggleAboutModal()" class="w-10 h-10 flex items-center justify-center bg-white/10 rounded-full hover:bg-white/20 hover:rotate-90 transition-all duration-300"><i data-lucide="x" class="w-5 h-5"></i></button>
                    </div>
                    <div class="p-5 overflow-y-auto space-y-4">
                        <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                            <h4 class="font-black text-[#6E1418] text-base mb-1">Resta Events Booking</h4>
                            <p class="text-sm text-slate-600 font-bold leading-relaxed">نظام لإدارة حجوزات القاعات والمناسبات (أفراح، مناسبات، فوتوسيشن) في فندق ريستا بورسعيد، مع تقويم لكل قاعة ومتابعة المدفوعات والإشعارات ومزامنة لحظية بين المستخدمين.</p>
                            <p class="text-xs text-slate-500 mt-2 leading-relaxed" dir="ltr">A booking management system for halls and events at Resta Port Said Hotel, with per-hall calendars, payments, notifications and real-time sync.</p>
                        </div>
                        <div class="rounded-2xl border border-slate-200 p-4 flex items-center gap-4">
                            <div class="w-14 h-14 rounded-2xl bg-[#6E1418] text-white flex items-center justify-center font-black text-lg shrink-0">MS</div>
                            <div class="min-w-0">
                                <p class="text-[11px] font-black text-[#A88A45] mb-0.5">تصميم وتطوير · Designed &amp; developed by</p>
                                <p class="font-black text-slate-800 text-base" dir="ltr">${ABOUT_DESIGNER.name}</p>
                                <a href="mailto:${ABOUT_DESIGNER.email}" class="text-sm font-bold text-[#6E1418] hover:underline inline-flex items-center gap-1.5 break-all" dir="ltr"><i data-lucide="mail" class="w-4 h-4 shrink-0"></i>${ABOUT_DESIGNER.email}</a>
                                <a href="tel:${ABOUT_DESIGNER.phoneIntl}" class="mt-1 text-sm font-bold text-[#6E1418] hover:underline flex items-center gap-1.5" dir="ltr"><i data-lucide="phone" class="w-4 h-4 shrink-0"></i>${ABOUT_DESIGNER.phone}</a>
                            </div>
                        </div>
                        <div class="rounded-2xl border border-slate-200 p-4 flex items-center justify-between gap-3">
                            <div class="min-w-0">
                                <p class="text-[11px] font-black text-[#A88A45] mb-0.5">رقم الإصدار · Version</p>
                                <p class="font-black text-slate-800 text-lg tracking-wide" dir="ltr">${escapeHtml(APP_VERSION || '—')}</p>
                                ${prettyAppVersion(APP_VERSION) ? `<p class="text-xs text-slate-500 font-bold mt-0.5">${prettyAppVersion(APP_VERSION)}</p>` : ''}
                            </div>
                            ${getStylesVersion() ? `<div class="shrink-0 text-left"><p class="text-[10px] font-bold text-slate-400">التصميم · styles</p><p class="text-xs font-black text-slate-500" dir="ltr">${escapeHtml(getStylesVersion())}</p></div>` : ''}
                        </div>
                        <button onclick="downloadAboutTxt()" class="w-full py-3.5 rounded-xl bg-[#6E1418] hover:bg-[#5a1013] text-white font-black text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98]">
                            <i data-lucide="file-text" class="w-5 h-5"></i> تحميل شرح المميزات وطريقة العمل (TXT)
                        </button>
                    </div>
                </div>`;
            document.body.appendChild(m);
            return m;
        }

        function toggleAboutModal() {
            const m = ensureAboutModal();
            const opening = m.classList.contains('hidden');
            m.classList.toggle('hidden');
            if (opening && window.lucide) lucide.createIcons();
        }

        function downloadAboutTxt() {
            try {
                const blob = new Blob(['\uFEFF' + ABOUT_TXT_CONTENT.split('__VERSION__').join(APP_VERSION || '\u2014').split('__EMAIL__').join(ABOUT_DESIGNER.email)], { type: 'text/plain;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'Resta-Events-Booking-Guide.txt';
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                setTimeout(() => URL.revokeObjectURL(url), 1500);
            } catch (err) {
                console.error('about txt download failed', err);
                showToast('تعذر تحميل الملف', 'error');
            }
        }


        // ─── الكمبيوتر فقط (1440px وأكبر): شريط الشهور + "الأيام المتاحة" في مساحة الهيدر الفاضية ───
        // مخفي بالـ CSS (.hdr-cal-nav) على الموبايل والشاشات الأصغر، ونسخة الداشبورد (.dash-cal-nav) هي اللي بتشتغل هناك.
        function renderHeaderCalNavHtml() {
            const _d = new Date(state.currentYear, state.currentMonth);
            const _label = _d.toLocaleString('ar-EG', { month: 'long' }) + ' (' + (state.currentMonth + 1).toLocaleString('ar-EG') + ') ' + _d.toLocaleString('ar-EG', { year: 'numeric' });
            return `
                    <div class="hdr-cal-nav">
                        <div class="flex shrink-0 bg-slate-50 border border-slate-200 rounded-lg p-0.5 shadow-sm">
                            <button onclick="changeMonth(-1)" ondragover="handleMonthNavDragOver(event, -1)" ondragleave="handleMonthNavDragLeave(event)" data-month-nav="-1" class="p-1 hover:bg-white rounded-lg shadow-sm hover:shadow text-slate-600 hover:text-[#6E1418] transition-all"><i data-lucide="chevron-right" class="w-4 h-4"></i></button>
                            <span class="px-3 py-0.5 text-sm font-black text-[#6E1418] flex items-center justify-center tracking-wide whitespace-nowrap">${_label}</span>
                            <button onclick="changeMonth(1)" ondragover="handleMonthNavDragOver(event, 1)" ondragleave="handleMonthNavDragLeave(event)" data-month-nav="1" class="p-1 hover:bg-white rounded-lg shadow-sm hover:shadow text-slate-600 hover:text-[#6E1418] transition-all"><i data-lucide="chevron-left" class="w-4 h-4"></i></button>
                        </div>
                        ${renderFreeHallSelectHtml('Hdr')}
                    </div>`;
        }

        // زر الشات العام في الهيدر (للموظفين والزائرين) + شارة الرسائل الجديدة
        function renderGcHeaderBtnHtml() {
            const n = _gcUnreadCount();
            return `<button onclick="openGroupChat()" class="relative p-2 sm:p-2.5 text-slate-500 hover:text-[#6E1418] hover:bg-slate-100 rounded-xl transition-all shrink-0" title="الشات العام">
                                <i data-lucide="message-circle" class="w-5 h-5"></i>
                                <span id="gcBadge" class="${n > 0 ? '' : 'hidden '}absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#6E1418] text-white text-[10px] font-black flex items-center justify-center leading-none">${n > 9 ? '9+' : n}</span>
                            </button>`;
        }

        function renderHeader() {
            return `
                <header class="glass-panel sticky top-0 z-40 border-b border-slate-200 shadow-sm">
                    <div class="max-w-7xl mx-auto px-2 sm:px-6 h-16 sm:h-20 flex items-center justify-between">
                    ${renderHeaderCalNavHtml()}
                        


                        <div class="flex items-center gap-1 sm:gap-3 flex-nowrap justify-end">
                            ${renderHeaderAccountHtml()}
                            ${!isGuest() ? `
                            <button onclick="toggleMenuViewer('set')" class="hdr-mv-btn sm:inline-block relative p-1.5 sm:p-2.5 text-slate-500 hover:text-[#6E1418] hover:bg-slate-100 rounded-xl transition-all shrink-0" title="محتويات Set Menus">
                                <i data-lucide="utensils-crossed" class="w-[18px] h-[18px] sm:w-5 sm:h-5"></i>
                            </button>
                            <button onclick="toggleMenuViewer('wedding')" class="hdr-mv-btn sm:inline-block relative p-1.5 sm:p-2.5 text-slate-500 hover:text-[#6E1418] hover:bg-slate-100 rounded-xl transition-all shrink-0" title="محتويات باقات الأفراح">
                                <i data-lucide="cake" class="w-[18px] h-[18px] sm:w-5 sm:h-5"></i>
                            </button>
                            <button onclick="toggleMenuViewer('greenhouse')" class="hdr-mv-btn sm:inline-block relative p-1.5 sm:p-2.5 text-slate-500 hover:text-[#6E1418] hover:bg-slate-100 rounded-xl transition-all shrink-0" title="الألاكارت">
                                <i data-lucide="leaf" class="w-[18px] h-[18px] sm:w-5 sm:h-5"></i>
                            </button>
                            <button onclick="toggleMenuViewer('beverage')" class="hdr-mv-btn sm:inline-block relative p-1.5 sm:p-2.5 text-slate-500 hover:text-[#6E1418] hover:bg-slate-100 rounded-xl transition-all shrink-0" title="قائمة المشروبات">
                                <i data-lucide="wine" class="w-[18px] h-[18px] sm:w-5 sm:h-5"></i>
                            </button>
                            <div class="flex items-center bg-slate-100 rounded-xl p-0.5 gap-0.5 shrink-0">
                                <button onclick="performUndo()" ${moveUndoStack.length === 0 ? 'disabled' : ''} class="p-1.5 sm:p-2 text-slate-500 hover:text-[#6E1418] hover:bg-white rounded-lg transition-all disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-slate-500" title="تراجع عن آخر نقل">
                                    <i data-lucide="undo-2" class="w-4 h-4 sm:w-5 sm:h-5"></i>
                                </button>
                                <button onclick="performRedo()" ${moveRedoStack.length === 0 ? 'disabled' : ''} class="p-1.5 sm:p-2 text-slate-500 hover:text-[#6E1418] hover:bg-white rounded-lg transition-all disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-slate-500" title="إعادة آخر نقل">
                                    <i data-lucide="redo-2" class="w-4 h-4 sm:w-5 sm:h-5"></i>
                                </button>
                            </div>

                            ${renderGcHeaderBtnHtml()}
                            <button onclick="toggleNotificationsModal()" class="relative p-2 sm:p-2.5 text-slate-500 hover:text-[#6E1418] hover:bg-slate-100 rounded-xl transition-all shrink-0" title="الإشعارات">
                                <i data-lucide="bell" class="w-5 h-5"></i>
                                ${_unreadNotifCount() > 0 ? '<span class="notif-count-badge absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#6E1418] text-white text-[10px] font-black flex items-center justify-center leading-none">' + _unreadNotifCount() + '</span>' : ''}
                            </button>
                            ` : `
                            <button onclick="toggleMenuViewer('set')" class="hdr-mv-btn sm:inline-block relative p-1.5 sm:p-2.5 text-slate-500 hover:text-[#6E1418] hover:bg-slate-100 rounded-xl transition-all shrink-0" title="محتويات Set Menus">
                                <i data-lucide="utensils-crossed" class="w-[18px] h-[18px] sm:w-5 sm:h-5"></i>
                            </button>
                            <button onclick="toggleMenuViewer('wedding')" class="hdr-mv-btn sm:inline-block relative p-1.5 sm:p-2.5 text-slate-500 hover:text-[#6E1418] hover:bg-slate-100 rounded-xl transition-all shrink-0" title="محتويات باقات الأفراح">
                                <i data-lucide="cake" class="w-[18px] h-[18px] sm:w-5 sm:h-5"></i>
                            </button>
                            <button onclick="toggleMenuViewer('greenhouse')" class="hdr-mv-btn sm:inline-block relative p-1.5 sm:p-2.5 text-slate-500 hover:text-[#6E1418] hover:bg-slate-100 rounded-xl transition-all shrink-0" title="الألاكارت">
                                <i data-lucide="leaf" class="w-[18px] h-[18px] sm:w-5 sm:h-5"></i>
                            </button>
                            <button onclick="toggleMenuViewer('beverage')" class="hdr-mv-btn sm:inline-block relative p-1.5 sm:p-2.5 text-slate-500 hover:text-[#6E1418] hover:bg-slate-100 rounded-xl transition-all shrink-0" title="قائمة المشروبات">
                                <i data-lucide="wine" class="w-[18px] h-[18px] sm:w-5 sm:h-5"></i>
                            </button>
                            ${renderGcHeaderBtnHtml()}
                            <button onclick="toggleNotificationsModal()" class="relative p-2 sm:p-2.5 text-slate-500 hover:text-[#6E1418] hover:bg-slate-100 rounded-xl transition-all shrink-0" title="الإشعارات">
                                <i data-lucide="bell" class="w-5 h-5"></i>
                                ${_unreadNotifCount() > 0 ? '<span class="notif-count-badge absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#6E1418] text-white text-[10px] font-black flex items-center justify-center leading-none">' + _unreadNotifCount() + '</span>' : ''}
                            </button>
                            `}

                            <!-- زر المزيد (موبايل فقط) -->
                            <div class="relative shrink-0 sm:hidden hdr-dd" id="moreMenuContainer">
                                <button onclick="toggleHdrMenu('moreMenuDropdown', event)" class="p-2 text-slate-500 hover:text-[#6E1418] hover:bg-slate-100 rounded-xl transition-all" title="المزيد">
                                    <i data-lucide="more-vertical" class="w-5 h-5"></i>
                                </button>
                                <div id="moreMenuDropdown" class="sync-dropdown hdr-scroll hidden border border-slate-100">
                                    ${_hdrMobileMenuHtml()}
                                </div>
                            </div>

                            ${_hdrDesktopGroupsHtml()}
                            <!-- زر الوضع الداكن (ديسكتوب) -->
                            <button onclick="toggleTheme()" class="hidden sm:inline-block p-2 sm:p-2.5 text-slate-500 hover:text-[#6E1418] hover:bg-slate-100 rounded-xl transition-all shrink-0" title="${isDarkMode() ? 'الوضع الفاتح' : 'الوضع الداكن'}">
                                <i data-lucide="${isDarkMode() ? 'sun' : 'moon'}" class="w-5 h-5"></i>
                            </button>
                            <!-- زر الألعاب -->
                            <div class="relative shrink-0 hidden sm:block hdr-dd" id="gamesDropdownContainer">
                                <button onclick="toggleHdrMenu('gamesDropdown', event)" class="p-2 sm:p-2.5 text-slate-500 hover:text-[#A88A45] hover:bg-amber-50 rounded-xl transition-all" title="الألعاب">
                                    <i data-lucide="gamepad-2" class="w-5 h-5"></i>
                                </button>
                                <div id="gamesDropdown" class="sync-dropdown hidden border border-slate-100">
                                    <a href="https://salamam-art.github.io/RESTA-FB/games/pong.html" target="_blank" rel="noopener">
                                        <span class="w-8 h-8 rounded-lg bg-blue-50 flex items-center justify-center shrink-0">
                                            <i data-lucide="circle-dot" class="w-4 h-4 text-blue-600"></i>
                                        </span>
                                        Pong
                                    </a>
                                    <a href="https://salamam-art.github.io/RESTA-FB/games/snake.html" target="_blank" rel="noopener">
                                        <span class="w-8 h-8 rounded-lg bg-green-50 flex items-center justify-center shrink-0">
                                            <i data-lucide="dot" class="w-4 h-4 text-green-600"></i>
                                        </span>
                                        Snake
                                    </a>
                                    <a href="https://salamam-art.github.io/RESTA-FB/games/space-invaders.html" target="_blank" rel="noopener">
                                        <span class="w-8 h-8 rounded-lg bg-purple-50 flex items-center justify-center shrink-0">
                                            <i data-lucide="rocket" class="w-4 h-4 text-purple-600"></i>
                                        </span>
                                        Space Invaders
                                    </a>
                                    <a href="https://salamam-art.github.io/RESTA-FB/games/solitaire.html" target="_blank" rel="noopener">
                                        <span class="w-8 h-8 rounded-lg bg-red-50 flex items-center justify-center shrink-0">
                                            <i data-lucide="spade" class="w-4 h-4 text-red-600"></i>
                                        </span>
                                        Solitaire
                                    </a>
                                    <a href="https://salamam-art.github.io/RESTA-FB/games/Arkanoid.html" target="_blank" rel="noopener">
                                        <span class="w-8 h-8 rounded-lg bg-orange-50 flex items-center justify-center shrink-0">
                                            <i data-lucide="brick-wall" class="w-4 h-4 text-orange-600"></i>
                                        </span>
                                        Arkanoid
                                    </a>
                                    <a href="https://salamam-art.github.io/RESTA-FB/games/Pac-Man.html" target="_blank" rel="noopener">
                                        <span class="w-8 h-8 rounded-lg bg-yellow-50 flex items-center justify-center shrink-0">
                                            <i data-lucide="ghost" class="w-4 h-4 text-yellow-600"></i>
                                        </span>
                                        Pac-Man
                                    </a>
                                    <a href="https://salamam-art.github.io/RESTA-FB/games/Tetris.html" target="_blank" rel="noopener">
                                        <span class="w-8 h-8 rounded-lg bg-cyan-50 flex items-center justify-center shrink-0">
                                            <i data-lucide="blocks" class="w-4 h-4 text-cyan-600"></i>
                                        </span>
                                        Tetris
                                    </a>
                                    <a href="https://salamam-art.github.io/RESTA-FB/games/roadrush.html" target="_blank" rel="noopener">
                                        <span class="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                                            <i data-lucide="car" class="w-4 h-4 text-slate-600"></i>
                                        </span>
                                        Road Rush
                                    </a>
                                </div>
                            </div>
                            ${!isGuest() ? `
                            <!-- زر About -->
                            <button onclick="closeHdrMenus(); toggleAboutModal()" class="hidden sm:inline-block p-2 sm:p-2.5 text-slate-500 hover:text-[#6E1418] hover:bg-slate-100 rounded-xl transition-all shrink-0" title="عن التطبيق / About">
                                <i data-lucide="info" class="w-5 h-5"></i>
                            </button>
                            <!-- مؤشر اتصال Firebase (نقطة ملونة) — الضغط عليها = مزامنة يدوية -->
                            <div class="relative shrink-0" id="syncDropdownContainer">
                                <button onclick="onFbDotClick()" class="p-2 sm:p-2.5 rounded-xl transition-all flex items-center justify-center" title="حالة الاتصال بـ Firebase">
                                    <span id="fbStatusDot" class="block w-3 h-3 rounded-full" style="background:${getFbStatus().c}; box-shadow:0 0 0 2px rgba(255,255,255,.85), 0 0 8px ${getFbStatus().c}"></span>
                                </button>
                            </div>
                            ` : ''}

                            ${state.currentUserEmail === ADMIN_EMAIL ? `
                                <button onclick="toggleUsersModal()" class="relative p-2 sm:p-2.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-all shrink-0" title="إدارة المستخدمين / المتصلون الآن">
                                    <i data-lucide="users" class="w-5 h-5"></i>
                                    <span id="onlineCountBadge" class="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-500 text-white text-[10px] font-black flex items-center justify-center leading-none">${getOnlineSummary().total}</span>
                                </button>
                            ` : ''}

                            ${((window.PublicKeyCredential || hasAndroidBiometricBridge()) && !_isDesktopBrowser() && state.currentUserEmail !== GUEST_EMAIL) ? `
                                <button onclick="toggleBiometricForCurrentUser()" class="hidden sm:inline-block p-2 sm:p-2.5 ${isBiometricRegisteredForCurrentUser() ? 'text-[#6E1418] bg-red-50' : 'text-slate-500 hover:text-[#6E1418] hover:bg-red-50'} rounded-xl transition-all shrink-0" title="${isBiometricRegisteredForCurrentUser() ? 'إلغاء الدخول بالبصمة' : 'تفعيل الدخول بالبصمة'}">
                                    <i data-lucide="fingerprint" class="w-5 h-5"></i>
                                </button>
                            ` : ''}

                            <div class="h-6 sm:h-8 w-px bg-slate-200 mx-0.5 sm:mx-2 shrink-0"></div>
                            
                            <button onclick="logout()" class="flex items-center gap-1 sm:gap-2 text-sm font-bold text-red-600 hover:bg-red-50 p-2 sm:px-4 sm:py-2 rounded-xl transition-all border border-transparent hover:border-red-100 shrink-0" title="خروج">
                                <span class="hidden sm:inline">خروج</span>
                                <i data-lucide="log-out" class="w-5 h-5"></i>
                            </button>
                        </div>
                    </div>
                </header>
            `;
        }

        // ─── الإحصائيات (كانت في الشاشة الرئيسية — أصبحت نافذة من قائمة الهيدر) ───
        function buildStatsSummaryHtml() {
            const totalBookings = state.bookings.length;
            const todayStr = new Date().toISOString().split('T')[0];
            const todayCount = state.bookings.filter(b => b.startDate === todayStr).length;
            return `
                <div class="bg-white rounded-[1.5rem] border border-slate-200 shadow-sm overflow-hidden flex flex-col md:flex-row mb-2">
                    <div class="bg-gradient-to-br from-[#6E1418] to-[#8a1c22] p-6 text-white md:w-1/3 flex flex-col justify-center relative overflow-hidden">
                        <div class="absolute -right-8 -top-8 w-32 h-32 bg-white/10 rounded-full blur-2xl"></div>
                        <div class="absolute -left-8 -bottom-8 w-24 h-24 bg-[#A88A45]/30 rounded-full blur-xl"></div>
                        
                        <h2 class="text-xl font-black mb-1 relative z-10">${isGuest() ? 'زائر' : (state.currentUserEmail || 'زائر')}</h2>
                        <p class="text-sm text-white/70 mb-6 relative z-10 font-medium">إحصائيات الحجوزات لجميع القاعات</p>
                        
                        <div class="grid grid-cols-2 gap-4 relative z-10">
                            <div class="bg-white/10 backdrop-blur-sm rounded-xl p-4 border border-white/20">
                                <p class="text-xs text-white/80 font-bold mb-1">إجمالي الحجوزات</p>
                                <p class="text-2xl font-black text-white">${totalBookings}</p>
                            </div>
                            <div class="bg-[#A88A45]/30 backdrop-blur-sm rounded-xl p-4 border border-[#A88A45]/50">
                                <p class="text-xs text-white/80 font-bold mb-1">حجوزات اليوم</p>
                                <p class="text-2xl font-black text-white">${todayCount}</p>
                            </div>
                        </div>
                    </div>
                    
                    <div class="flex-1 p-0 overflow-x-auto hall-stats-wrap">
                        <table class="w-full text-sm text-right hall-stats-table">
                            <thead class="bg-slate-50 text-slate-500 font-bold uppercase text-xs">
                                <tr>
                                    <th class="px-6 py-4">القاعة</th>
                                    <th class="px-6 py-4 text-center">النسبة من الإجمالي</th>
                                    <th class="px-6 py-4 text-center">الإجمالي</th>
                                    <th class="px-6 py-4 text-center">القادمة</th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-slate-100">
                                ${HALLS.map((hall) => {
                                    const total  = state.bookings.filter(b => b.hallId === hall.id).length;
                                    const future = state.bookings.filter(b => b.hallId === hall.id && b.startDate >= todayStr).length;
                                    const pct    = totalBookings > 0 ? Math.round((total / totalBookings) * 100) : 0;
                                    return `
                                        <tr class="hover:bg-slate-50/50 transition-colors">
                                            <td class="px-6 py-4 whitespace-nowrap">
                                                <div class="flex items-center gap-3">
                                                    <span class="inline-flex items-center justify-center w-8 h-8 rounded-lg shrink-0 ${hall.color}">
                                                        <i data-lucide="${hall.icon}" class="w-4 h-4"></i>
                                                    </span>
                                                    <span class="font-bold text-slate-700">${hall.name}</span>
                                                </div>
                                            </td>
                                            <td class="px-6 py-4 text-center w-1/3">
                                                <div class="flex items-center gap-3 justify-center">
                                                    <div class="w-full max-w-[120px] bg-slate-100 rounded-full h-2 overflow-hidden shadow-inner">
                                                        <div class="bg-[#6E1418] h-2 rounded-full transition-all duration-1000 ease-out" style="width: ${pct}%"></div>
                                                    </div>
                                                    <span class="text-xs font-bold text-slate-400 w-8">${pct}%</span>
                                                </div>
                                            </td>
                                            <td class="px-6 py-4 text-center font-black text-slate-700">${total}</td>
                                            <td class="px-6 py-4 text-center font-black text-emerald-600">${future}</td>
                                        </tr>
                                    `;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>
                </div>
            `;
        }

        // ═══════════════ الإحصائيات المالية (للأدمن فقط) ═══════════════
        let financePeriod = 'all';

        function fmtCompact(n) {
            n = Math.round(Number(n) || 0);
            if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
            if (n >= 1000) return Math.round(n / 1000) + 'K';
            return String(n);
        }

        // سجل مالي واحد لكل حجز (الحجز متعدد الأيام يتكرر كسجل لكل يوم، فنجمّعه بالـ groupId)
        function getFinanceRecords() {
            const map = new Map();
            state.bookings.forEach(b => {
                const isWedding = b.eventType === 'wedding' && b.wedding;
                const isOther = b.eventType === 'other' && b.otherMenu;
                if (!isWedding && !isOther) return;
                const key = b.groupId || String(b.id).split('_d')[0];
                const prev = map.get(key);
                if (prev && prev.date <= b.startDate) return;
                let total = 0, paid = 0, guests = 0;
                if (isWedding) {
                    const w = b.wedding;
                    total = Number(w.total) || 0;
                    paid = Array.isArray(w.payments) ? w.payments.reduce((x, n) => x + (Number(n) || 0), 0) : (Number(w.paidTotal) || 0);
                    guests = Number(w.guests) || 0;
                } else {
                    const om = b.otherMenu;
                    const menus = Array.isArray(om.menus) ? om.menus : [];
                    const equip = Array.isArray(om.equipment) ? om.equipment : [];
                    total = menus.reduce((x, m) => x + (Number(m.total) || 0), 0) + equip.reduce((x, e) => x + (Number(e.total) || 0), 0);
                    paid = (Array.isArray(om.payments) ? om.payments : []).reduce((x, n) => x + (Number(n) || 0), 0);
                    guests = menus.reduce((x, m) => x + (Number(m.guests) || 0), 0);
                }
                if (total <= 0 && paid <= 0) return;
                map.set(key, {
                    id: b.id, date: b.startDate, name: b.companyName || '-',
                    type: isWedding ? 'wedding' : 'other',
                    total, paid, guests, remaining: Math.max(0, total - paid)
                });
            });
            return Array.from(map.values());
        }

        function ensureFinanceModal() {
            let m = document.getElementById('financeStatsModal');
            if (m) return m;
            m = document.createElement('div');
            m.id = 'financeStatsModal';
            m.className = 'hidden fixed inset-0 z-50 flex items-center justify-center modal-backdrop p-4';
            m.setAttribute('onclick', 'if (event.target === this) toggleFinanceStatsModal()');
            m.innerHTML = `
                <div class="bg-white rounded-[2rem] w-full max-w-4xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col animate-fade-in">
                    <div class="px-6 py-5 bg-gradient-to-l from-[#6E1418] to-[#8a1c22] text-white flex justify-between items-center shrink-0">
                        <div class="flex items-center gap-3">
                            <div class="w-10 h-10 bg-white/10 rounded-xl flex items-center justify-center border border-white/20">
                                <i data-lucide="bar-chart-3" class="w-5 h-5 text-[#A88A45]"></i>
                            </div>
                            <h3 class="font-black text-xl tracking-wide">الإحصائيات المالية</h3>
                        </div>
                        <button onclick="toggleFinanceStatsModal()" class="w-10 h-10 flex items-center justify-center bg-white/10 rounded-full hover:bg-white/20 hover:rotate-90 transition-all duration-300">
                            <i data-lucide="x" class="w-5 h-5"></i>
                        </button>
                    </div>
                    <div class="px-4 py-3 bg-white border-b border-slate-200 flex items-center gap-2 shrink-0">
                        <i data-lucide="calendar" class="w-4 h-4 text-[#A88A45] shrink-0"></i>
                        <select id="financePeriodSelect" onchange="setFinancePeriod(this.value)" class="flex-1 min-w-0 bg-white text-slate-700 border border-slate-200 rounded-lg px-3 py-2 text-sm font-bold"></select>
                    </div>
                    <div id="financeStatsBody" class="overflow-y-auto flex-1 bg-slate-50 p-3 sm:p-5"></div>
                </div>`;
            document.body.appendChild(m);
            return m;
        }

        function toggleFinanceStatsModal() {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            const modal = ensureFinanceModal();
            if (modal.classList.contains('hidden')) {
                renderFinanceStats();
                modal.classList.remove('hidden');
            } else {
                modal.classList.add('hidden');
            }
        }

        function setFinancePeriod(v) {
            financePeriod = v || 'all';
            renderFinanceStats();
        }

        function openBookingFromFinance(date, id) {
            const m = document.getElementById('financeStatsModal');
            if (m) m.classList.add('hidden');
            showDayDetails(date, id);
        }

        function renderFinanceStats() {
            const all = getFinanceRecords();

            // قائمة الفترات المتاحة (سنوات + شهور فيها بيانات)
            const years = Array.from(new Set(all.map(r => r.date.slice(0, 4)))).sort().reverse();
            const months = Array.from(new Set(all.map(r => r.date.slice(0, 7)))).sort().reverse();
            if (financePeriod !== 'all' && !years.includes(financePeriod) && !months.includes(financePeriod)) financePeriod = 'all';
            const monthLabel = k => { const [y, m] = k.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' }); };
            const sel = document.getElementById('financePeriodSelect');
            if (sel) {
                sel.innerHTML = `<option value="all">كل الفترات</option>`
                    + (years.length ? `<optgroup label="السنوات">${years.map(y => `<option value="${y}">سنة ${y}</option>`).join('')}</optgroup>` : '')
                    + (months.length ? `<optgroup label="الشهور">${months.map(k => `<option value="${k}">${monthLabel(k)}</option>`).join('')}</optgroup>` : '');
                sel.value = financePeriod;
            }

            const body = document.getElementById('financeStatsBody');
            if (!body) return;
            const recs = all.filter(r => financePeriod === 'all' || r.date.startsWith(financePeriod));
            const todayStr = new Date().toISOString().split('T')[0];

            if (!recs.length) {
                body.innerHTML = `<div class="flex flex-col items-center gap-2 py-12 text-slate-400">
                    <i data-lucide="wallet" class="w-9 h-9 text-[#A88A45]/60"></i>
                    <div class="text-sm font-bold">لا توجد حجوزات بمبالغ مسجلة في هذه الفترة</div></div>`;
                refreshIcons('financeStatsModal');
                return;
            }

            const sum = (arr, k) => arr.reduce((x, r) => x + r[k], 0);
            const total = sum(recs, 'total'), paid = sum(recs, 'paid'), remaining = sum(recs, 'remaining');
            const pct = total > 0 ? Math.min(100, Math.round(paid / total * 100)) : 0;

            // 1) الملخص
            const card = (label, val, cls) => `<div class="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 shadow-sm">
                <div class="text-[11px] font-bold text-slate-400 mb-1">${label}</div>
                <div class="text-base sm:text-xl font-black ${cls}">${val}</div></div>`;
            const summaryHtml = `
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
                    ${card('عدد الحجوزات', recs.length, 'text-slate-800')}
                    ${card('إجمالي القيمة', fmtEGP(total), 'text-[#6E1418]')}
                    ${card('المحصّل', fmtEGP(paid), 'text-emerald-700')}
                    ${card('المتبقي', fmtEGP(remaining), remaining > 0 ? 'text-red-600' : 'text-emerald-700')}
                </div>
                <div class="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 shadow-sm mt-2 sm:mt-3">
                    <div class="flex justify-between text-xs font-black mb-2"><span class="text-slate-500">نسبة التحصيل</span><span class="text-[#6E1418]">${pct}%</span></div>
                    <div class="h-2.5 rounded-full bg-slate-100 overflow-hidden"><div class="h-full rounded-full bg-emerald-500" style="width:${pct}%"></div></div>
                </div>`;

            // 3) مقارنة النوعين
            const typeCard = (label, icon, list) => {
                const n = list.length;
                const t = sum(list, 'total'), p = sum(list, 'paid'), rem = sum(list, 'remaining'), g = sum(list, 'guests');
                const row = (l, v, cls) => `<div class="flex justify-between text-xs sm:text-sm py-1.5 border-b border-slate-100 last:border-0"><span class="text-slate-500 font-bold">${l}</span><span class="font-black ${cls || 'text-slate-800'}">${v}</span></div>`;
                return `<div class="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 shadow-sm">
                    <div class="flex items-center justify-between mb-2"><div class="text-sm font-black text-[#6E1418]">${icon} ${label}</div><div class="text-xs font-black text-slate-400">${n} حجز</div></div>
                    ${n ? `${row('إجمالي القيمة', fmtEGP(t))}
                    ${row('المحصّل', fmtEGP(p), 'text-emerald-700')}
                    ${row('المتبقي', fmtEGP(rem), rem > 0 ? 'text-red-600' : 'text-emerald-700')}
                    ${row('متوسط قيمة الحجز', fmtEGP(t / n))}
                    ${g > 0 ? row('متوسط عدد الأفراد', Math.round(g / n)) : ''}` : '<div class="text-xs font-bold text-slate-400 py-3 text-center">لا توجد حجوزات</div>'}
                </div>`;
            };
            const typesHtml = `<div class="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3">
                ${typeCard('فرح / خطوبة', '💍', recs.filter(r => r.type === 'wedding'))}
                ${typeCard('مناسبات خاصة', '🎉', recs.filter(r => r.type === 'other'))}
            </div>`;

            // 2) المتبقي على العملاء
            const owing = recs.filter(r => r.remaining > 0).sort((a, b) => a.date.localeCompare(b.date));
            const LIMIT = 30;
            const owingHtml = owing.length ? owing.slice(0, LIMIT).map(r => {
                const days = diffDaysDateStr(todayStr, r.date);
                const badge = days < 0
                    ? '<span class="px-1.5 py-0.5 rounded-md bg-red-50 text-red-600 text-[10px] font-black">فات موعده</span>'
                    : (days <= 14 ? '<span class="px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-700 text-[10px] font-black">قريب</span>' : '');
                const dLabel = new Date(r.date + 'T00:00:00').toLocaleDateString('ar-EG', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
                return `<button onclick="openBookingFromFinance('${r.date}', '${r.id}')" class="w-full text-right flex items-center gap-3 px-3 py-2.5 bg-white border border-slate-200 rounded-xl hover:border-[#A88A45] transition-colors">
                    <div class="min-w-0 flex-1">
                        <div class="text-sm font-black text-slate-800 truncate">${r.type === 'wedding' ? '💍 ' : ''}${escapeHtml(r.name)}</div>
                        <div class="flex items-center gap-1.5 text-[11px] font-bold text-slate-400 mt-0.5"><span>${dLabel}</span>${badge}</div>
                    </div>
                    <div class="shrink-0 text-left">
                        <div class="text-sm font-black text-red-600">${fmtEGP(r.remaining)}</div>
                        <div class="text-[10px] font-bold text-slate-400">من ${fmtEGP(r.total)}</div>
                    </div>
                </button>`;
            }).join('') + (owing.length > LIMIT ? `<div class="text-center text-[11px] font-bold text-slate-400 pt-1">و ${owing.length - LIMIT} حجز آخر</div>` : '')
                : `<div class="flex flex-col items-center gap-1 py-6 text-slate-400"><i data-lucide="circle-check" class="w-7 h-7 text-emerald-500/70"></i><div class="text-xs font-bold">لا يوجد متبقي على أي عميل في هذه الفترة</div></div>`;

            // 4) الرسم الشهري (يتجاهل فلتر الشهر: آخر 12 شهر، أو شهور السنة المختارة)
            const pad2 = n => String(n).padStart(2, '0');
            let keys = [];
            if (/^\d{4}$/.test(financePeriod)) {
                for (let m = 1; m <= 12; m++) keys.push(`${financePeriod}-${pad2(m)}`);
            } else {
                const nowKey = todayStr.slice(0, 7);
                const lastKey = all.reduce((mx, r) => r.date.slice(0, 7) > mx ? r.date.slice(0, 7) : mx, nowKey);
                const [ly, lm] = lastKey.split('-').map(Number);
                for (let i = 11; i >= 0; i--) { const d = new Date(ly, lm - 1 - i, 1); keys.push(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}`); }
            }
            const series = keys.map(k => {
                const list = all.filter(r => r.date.startsWith(k));
                return { k, total: sum(list, 'total'), paid: Math.min(sum(list, 'paid'), sum(list, 'total')) };
            });
            const maxV = Math.max(1, ...series.map(x => x.total));
            const H = 140;
            const barsHtml = series.map((x, i) => {
                const [y, m] = x.k.split('-').map(Number);
                const mName = new Date(y, m - 1, 1).toLocaleDateString('ar-EG', { month: 'short' });
                const yy = new Date(y, m - 1, 1).toLocaleDateString('ar-EG', { year: '2-digit' });
                const h = Math.round(x.total / maxV * H), hp = Math.round(x.paid / maxV * H);
                const prev = i > 0 ? series[i - 1].total : 0;
                let chg = '';
                if (prev > 0 && x.total > 0) {
                    const c = Math.round((x.total - prev) / prev * 100);
                    chg = `<div class="text-[9px] font-black ${c >= 0 ? 'text-emerald-600' : 'text-red-500'}">${c >= 0 ? '▲' : '▼'}${Math.abs(c)}%</div>`;
                } else { chg = '<div class="text-[9px]">&nbsp;</div>'; }
                return `<div class="flex-1 min-w-[48px] flex flex-col items-center justify-end">
                    <div class="text-[10px] font-black text-slate-500 mb-1">${x.total > 0 ? fmtCompact(x.total) : ''}</div>
                    <div class="w-full max-w-[30px] flex flex-col justify-end rounded-t-md overflow-hidden" style="height:${H}px;">
                        <div style="height:${Math.max(0, h - hp)}px;" class="bg-[#A88A45]/40"></div>
                        <div style="height:${hp}px;" class="bg-[#6E1418]"></div>
                    </div>
                    <div class="text-[10px] font-bold text-slate-500 mt-1">${mName}</div>
                    <div class="text-[9px] font-bold text-slate-400">${yy}</div>
                    ${chg}
                </div>`;
            }).join('');
            const chartHtml = `<div class="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 shadow-sm">
                <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-bold text-slate-500 mb-3">
                    <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded bg-[#6E1418] inline-block"></span>المحصّل</span>
                    <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded bg-[#A88A45]/40 inline-block"></span>المتبقي</span>
                    <span class="text-slate-400">(ارتفاع العمود = إجمالي القيمة، والنسبة = التغيّر عن الشهر السابق)</span>
                </div>
                <div class="overflow-x-auto"><div class="flex items-end gap-1.5" style="min-width:620px;">${barsHtml}</div></div>
            </div>`;

            const sec = (title, icon, inner) => `<div class="mt-4 sm:mt-5">
                <div class="flex items-center gap-2 mb-2 px-1"><i data-lucide="${icon}" class="w-4 h-4 text-[#A88A45]"></i><h4 class="text-sm font-black text-[#6E1418]">${title}</h4></div>${inner}</div>`;
            body.innerHTML = summaryHtml
                + sec('الفرح / الخطوبة مقابل المناسبات الخاصة', 'layers', typesHtml)
                + sec('القيمة الشهرية', 'bar-chart-3', chartHtml)
                + sec(`المتبقي على العملاء (${owing.length})`, 'wallet', `<div class="flex flex-col gap-1.5">${owingHtml}</div>`);
            refreshIcons('financeStatsModal');
        }

        function toggleStatsModal() {
            const modal = document.getElementById('statsModal');
            if (!modal) return;
            if (modal.classList.contains('hidden')) {
                document.getElementById('statsModalBody').innerHTML = buildStatsSummaryHtml();
                modal.classList.remove('hidden');
                if (typeof lucide !== "undefined") refreshIcons('statsModal');
            } else {
                modal.classList.add('hidden');
            }
        }

        function renderDashboard() {
            const totalBookings = state.bookings.length;
            const todayStr = new Date().toISOString().split('T')[0];
            const todayCount = state.bookings.filter(b => b.startDate === todayStr).length;
            const futureCount = state.bookings.filter(b => b.startDate >= todayStr).length;

            const accountLabel = isGuest() ? (getGuestName() ? 'زائر: ' + getGuestName() : 'زائر') : (state.currentUserEmail || 'زائر');
            const avatarOn = avatarEnabled();
            if (avatarOn) ensureAvatarListener();

            return `
                <div class="dash-main-card bg-white rounded-2xl md:rounded-[2rem] shadow-sm border border-slate-200 p-1.5 md:p-8">
                    <div class="dash-cal-nav relative flex flex-row flex-nowrap items-center justify-center mb-1.5 md:mb-3 gap-1 md:gap-3">
                        <div class="flex shrink-0 bg-slate-50 border border-slate-200 rounded-lg p-0.5 shadow-sm">
                            <button onclick="${isWeekMode() ? 'changeWeek(-1)' : 'changeMonth(-1)'}" ${isWeekMode() ? '' : `ondragover="handleMonthNavDragOver(event, -1)" ondragleave="handleMonthNavDragLeave(event)"`} data-month-nav="-1" class="p-1 hover:bg-white rounded-lg shadow-sm hover:shadow text-slate-600 hover:text-[#6E1418] transition-all"><i data-lucide="chevron-right" class="w-4 h-4"></i></button>
                            <span class="px-1 py-0.5 md:px-4 text-xs md:text-sm font-black text-[#6E1418] flex items-center justify-center tracking-wide">
                                ${isWeekMode() ? weekRangeLabel() : (() => { const _d = new Date(state.currentYear, state.currentMonth); return _d.toLocaleString('ar-EG', { month: 'long' }) + ' (' + (state.currentMonth + 1).toLocaleString('ar-EG') + ') ' + _d.toLocaleString('ar-EG', { year: 'numeric' }); })()}
                            </span>
                            <button onclick="${isWeekMode() ? 'changeWeek(1)' : 'changeMonth(1)'}" ${isWeekMode() ? '' : `ondragover="handleMonthNavDragOver(event, 1)" ondragleave="handleMonthNavDragLeave(event)"`} data-month-nav="1" class="p-1 hover:bg-white rounded-lg shadow-sm hover:shadow text-slate-600 hover:text-[#6E1418] transition-all"><i data-lucide="chevron-left" class="w-4 h-4"></i></button>
                        </div>
                        <div class="contents">
                        <div class="md:hidden inline-flex shrink-0 bg-slate-50 border border-slate-200 rounded-lg p-0.5 shadow-sm text-[11px] font-black">
                            <button onclick="setCalView('month')" class="px-2.5 py-1 rounded-md transition-all ${isWeekMode() ? 'text-slate-500' : 'bg-white shadow-sm text-[#6E1418]'}">شهر</button>
                            <button onclick="setCalView('week')" class="px-2.5 py-1 rounded-md transition-all ${isWeekMode() ? 'bg-white shadow-sm text-[#6E1418]' : 'text-slate-500'}">أسبوع</button>
                        </div>
                        ${renderFreeHallSelectHtml()}
                        </div>
                    </div>
                    ${isWeekMode() ? renderFreeDaysSummaryHtml() + renderWeekViewHtml() : `${renderCalendar(true)}
                    ${renderFreeDaysSummaryHtml()}
                    <div id="dayAgenda" class="day-agenda">${renderDayAgendaHtml()}</div>`}
                </div>
            `;
        }

        function renderCalendar(isDashboard) {
            const year = state.currentYear;
            const month = state.currentMonth;
            const daysInMonth = new Date(year, month + 1, 0).getDate();
            const firstDayIndex = new Date(year, month, 1).getDay();
            const paddingDays = (firstDayIndex + 1) % 7;
            const days = [];

            // MAX_VISIBLE: الحد الأقصى لعدد الحجوزات المعروضة في كل خلية
            // بناءً على ارتفاع الخلية (150px): header≈32px, كل tag≈25px → (150-32)/25 ≈ 4
            const MAX_VISIBLE = window.matchMedia('(max-width: 767px)').matches ? 2 : 4; // موبايل: خلية أصغر فتظهر حجزين + زر المزيد

            for (let i = 0; i < paddingDays; i++) {
                days.push('<div class="rounded-xl bg-transparent" style="height:150px;"></div>');
            }

            for (let i = 1; i <= daysInMonth; i++) {
                const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
                let dayBookings = state.bookings.filter(b => b.startDate === dateStr);
                
                if (!isDashboard) {
                    dayBookings = dayBookings.filter(b => b.hallId === state.selectedHall.id);
                }
                
                dayBookings.sort((a, b) => {
                    if (!a.startTime) return -1;
                    if (!b.startTime) return 1;
                    return a.startTime.localeCompare(b.startTime);
                });

                const dayHolds = tempHoldsOn(dateStr, isDashboard ? null : state.selectedHall.id);
                const totalCount = dayBookings.length + dayHolds.length;
                const visibleBookings = dayBookings.slice(0, MAX_VISIBLE);
                const visibleHolds = dayHolds.slice(0, Math.max(0, MAX_VISIBLE - visibleBookings.length));
                const hiddenCount = totalCount - visibleBookings.length - visibleHolds.length;
                const holdTagsHtml = visibleHolds.map(t => tempTagHtml(t, dateStr)).join('');

                const tagsHtml = visibleBookings.map(b => {
                    const hall = findHall(b.hallId) || { name: b.hallId || 'غير معروف', color: 'bg-gray-100 text-gray-500', border: 'border-gray-200' };
                    const isMyBooking = b.createdBy === state.currentUserEmail;
                    const canDrag = !isGuest() && (state.currentUserEmail === ADMIN_EMAIL || isMyBooking);
                    return `
                        <div class="booking-tag ${hall.color} ${hall.border} ${isMyBooking ? 'my-booking' : ''}"
                             title="${b.eventType === 'photoshoot' ? escapeHtml(calLabel(b)) : hall.name + ': ' + escapeHtml(calLabel(b))}${canDrag ? ' (اسحب لنقل الحجز ليوم آخر)' : ''}"
                             draggable="${canDrag}"
                             ondragstart="${canDrag ? `handleBookingDragStart(event, '${b.id}')` : ''}"
                             ondragend="${canDrag ? 'handleBookingDragEnd(event)' : ''}"
                             ontouchstart="${canDrag ? `handleBookingTouchStart(event, '${b.id}')` : ''}"
                             ontouchmove="${canDrag ? 'handleBookingTouchMove(event)' : ''}"
                             ontouchend="${canDrag ? 'handleBookingTouchEnd(event)' : ''}"
                             ontouchcancel="${canDrag ? 'handleBookingTouchCancel(event)' : ''}">
                            <div class="w-1.5 h-1.5 rounded-full bg-current opacity-70 shrink-0" style="min-width:6px;"></div>
                            <span>${escapeHtml(calLabel(b))}</span>
                        </div>
                    `;
                }).join('');

                const moreHtml = hiddenCount > 0
                    ? `<div class="more-bookings-btn" onclick="event.stopPropagation(); showDayDetails('${dateStr}')" title="عرض جميع الحجوزات">+${hiddenCount} المزيد</div>`
                    : '';

                const isToday = new Date().toISOString().split('T')[0] === dateStr;
                const isPast = isPastDateStr(dateStr);
                const isFreeCell = isDashboard && freeDaysModeOn() && isHallFreeOn(state.freeHallId, dateStr);
                const heat = totalCount === 0 ? 0 : totalCount === 1 ? 1 : totalCount === 2 ? 2 : totalCount <= 4 ? 3 : 4;
                const dotsHtml = dayBookings.slice(0, 8).map(b =>
                    `<span class="day-dot" style="background:${hallDotColor(b.hallId)};"></span>`
                ).join('');
                days.push(`
                    <div onclick="handleDayClick('${dateStr}')"
                         ondragover="handleDayDragOver(event)"
                         ondragleave="handleDayDragLeave(event)"
                         ondrop="handleDayDrop(event, '${dateStr}')"
                         data-date="${dateStr}"
                         class="day-cell ${isToday ? 'today-active z-10' : ''} ${heat ? 'heat-' + heat : ''} ${state.selectedDay === dateStr ? 'selected-day' : ''} ${isPast ? 'past-day' : ''} ${isFreeCell ? 'free-day' : ''} cursor-pointer group">
                        ${isFreeCell ? '<span class="free-mark">✓</span>' : ''}
                        <div class="flex items-center justify-between mb-1" style="flex-shrink:0;">
                            <span class="text-sm font-black w-7 h-7 flex items-center justify-center rounded-lg ${isToday ? 'bg-[#6E1418] text-white' : 'text-slate-500 group-hover:bg-slate-100 transition-colors'}">${i}</span>
                            ${state.currentUserEmail === ADMIN_EMAIL ? `<button type="button" class="day-note-btn" onclick="event.stopPropagation(); openDayNoteEditor('${dateStr}')" title="${getDayNote(dateStr) ? 'تعديل ملاحظة اليوم' : 'إضافة ملاحظة لهذا اليوم'}">📌</button>` : ''}
                            ${totalCount > 0 ? `<span class="text-[10px] font-bold text-slate-400 bg-slate-50 px-1.5 py-0.5 rounded">${totalCount}</span>` : ''}
                        </div>
                        <div class="day-bookings-container">
                            ${dayNoteChipHtml(dateStr)}
                            ${tagsHtml}${holdTagsHtml}
                            ${moreHtml}
                        </div>
                        <div class="day-dots">${dotsHtml}</div>
                    </div>
                `);
            }

            const weekDays = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
            return `
                <div class="calendar-scroll-wrapper">
                    <div class="calendar-fixed-width calendar-wrapper">
                        <div class="calendar-header-row">
                            ${weekDays.map(d => `<div>${d}</div>`).join('')}
                        </div>
                        <div class="calendar-grid shadow-inner border border-slate-100">
                            ${days.join('')}
                        </div>
                    </div>
                </div>
            `;
        }

        // ─── قائمة المزيد (موبايل) ──────────────────────────────────────
        function toggleMoreMenu(e) {
            if (e) e.stopPropagation();
            const dd = document.getElementById('moreMenuDropdown');
            if (dd) dd.classList.toggle('hidden');
        }

        function toggleGamesMenu(e) {
            if (e) e.stopPropagation();
            const dd = document.getElementById('gamesDropdown');
            if (dd) dd.classList.toggle('hidden');
        }

        // ─── Calendar Day Click Handler ───────────────────────────────────
        function handleDayClick(dateStr) {
            if (isMobileCalendar()) { selectCalendarDay(dateStr); return; }
            // وضع "الأيام الفاضية" (كمبيوتر): الضغط على يوم فاضي في القاعة المختارة يفتح حجز جديد بالقاعة جاهزة
            if (!isGuest() && freeDaysModeOn() && isHallFreeOn(state.freeHallId, dateStr)) {
                openNewBookingForDate(dateStr, state.freeHallId);
                return;
            }
            let dayBookings = state.bookings.filter(b => b.startDate === dateStr);
            if (state.view !== 'dashboard' && state.selectedHall) {
                dayBookings = dayBookings.filter(b => b.hallId === state.selectedHall.id);
            }
            if (dayBookings.length === 0) {
                openNewBookingForDate(dateStr);
            } else {
                showDayDetails(dateStr);
            }
        }

        // ─── Open New Booking Modal Pre-filled for a Specific Date ───────
        function openNewBookingForDate(dateStr, preHallId, confirmTempId) {
            if (isGuest()) return;
            state.confirmingTempId = confirmTempId || null;
            if (state.currentUserEmail !== ADMIN_EMAIL && isPastDateStr(dateStr)) {
                state.confirmingTempId = null;
                showToast('لا يمكن إضافة حجوزات في الأيام المنصرمة.', 'error');
                return;
            }
            state.editingBookingId = null;

            // القاعة تُحذف من القائمة فقط إذا كانت محجوزة يوم كامل (بدون توقيت)
            // أما إذا كانت محجوزة بوقت محدد فتظهر في القائمة ويتم التحقق من التعارض عند الحفظ
            const fullDayBookedHallIds = state.bookings
                .filter(b => b.startDate === dateStr && (!b.startTime || !b.endTime))
                .map(b => b.hallId);
            // قاعات منيو المناسبات الخاصة (بدون وقت محدد) = القاعة محجوزة اليوم كله
            state.bookings.forEach(b => {
                if (b.eventType === 'other' && b.otherMenu && Array.isArray(b.otherMenu.menus)) {
                    b.otherMenu.menus.forEach(m => {
                        if (m && m.hallId && m.date === dateStr && !m.time && m.hallId !== PHOTO_HALL_ID) fullDayBookedHallIds.push(m.hallId);
                    });
                }
            });
            // قاعات عليها حجز مؤقت في اليوم ده = مقفولة (إلا الحجز المؤقت اللي بيتأكد دلوقتي)
            tempHoldsOn(dateStr).forEach(t => { if (t.id !== state.confirmingTempId) fullDayBookedHallIds.push(t.hallId); });
            const availableHalls = HALLS.filter(h => !fullDayBookedHallIds.includes(h.id));

            if (availableHalls.length === 0) {
                state.confirmingTempId = null;
                showToast('جميع القاعات محجوزة بشكل كامل في هذا اليوم', 'error');
                return;
            }

            const modal  = document.getElementById('globalBookingModal');
            const select = document.getElementById('globalHallSelect');
            const form   = document.getElementById('globalBookingForm');

            // عرض القاعات المتاحة فقط
            select.innerHTML = '<option value="">-- يرجى تحديد القاعة --</option>' +
                availableHalls.map(h => '<option value="' + h.id + '">' + h.name + '</option>').join('');

            form.reset();
            select.value = '';
            // لو جاي من وضع "الأيام الفاضية": نختار القاعة المطلوبة تلقائيًا (لو لسه متاحة)
            if (preHallId && availableHalls.some(h => h.id === preHallId)) select.value = preHallId;
            form.querySelector('input[name="dateFrom"]').value = dateStr;
            form.querySelector('input[name="dateTo"]').value   = dateStr;
            form.querySelector('input[name="employee"]').value = getDefaultEmployeeName();
            document.getElementById('globalEventType').value = 'normal';
            document.getElementById('weddingCalcSection').classList.add('hidden');
            document.getElementById('otherEventMenuSection').classList.add('hidden');
            fillWeddingFormFromBooking(null);
            fillOtherMenuFormFromBooking(null);

            // إظهار قسم "نوع الحجز" للأدمن فقط
            const bookingTypeSection = document.getElementById('bookingTypeSection');
            if (bookingTypeSection) {
                if (!isGuest()) {
                    bookingTypeSection.classList.remove('hidden');
                } else {
                    bookingTypeSection.classList.add('hidden');
                    document.getElementById('globalEventType').value = 'normal';
                    document.getElementById('weddingCalcSection').classList.add('hidden');
                    document.getElementById('otherEventMenuSection').classList.add('hidden');
                }
            }

            form.querySelector('button[type="submit"]').innerHTML =
                '<i data-lucide="check-circle" class="w-6 h-6 text-[#A88A45]"></i><span>حفظ بيانات الحجز</span>';

            const titleEl = document.getElementById('globalModalTitle');
            if (titleEl) titleEl.textContent = 'حجز جديد';
            setPsSwitch(true);

            // إغلاق نافذة التفاصيل إن كانت مفتوحة
            document.getElementById('detailsModal').classList.add('hidden');

            modal.classList.remove('hidden');
            if (typeof lucide !== "undefined") refreshIcons('globalBookingModal');
        }

        // ─── Attachment Links (multi-link support) ─────────────────────────
        function addLinkField(value) {
            const container = document.getElementById('linksContainer');
            if (!container) return;
            const row = document.createElement('div');
            row.className = 'flex items-center gap-2';
            row.innerHTML =
                '<input type="url" name="links[]" placeholder="https://..." dir="ltr" class="text-left flex-1">' +
                '<button type="button" onclick="removeLinkField(this)" class="shrink-0 w-10 h-10 flex items-center justify-center rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors" title="حذف الرابط"><i data-lucide="x" class="w-4 h-4"></i></button>';
            container.appendChild(row);
            if (typeof value === 'string') row.querySelector('input').value = value;
            if (typeof lucide !== "undefined") refreshIcons('linksContainer');
        }

        function removeLinkField(btn) {
            const container = document.getElementById('linksContainer');
            if (!container) return;
            const row = btn.closest('div');
            // Keep at least one (empty) row so the user always has a field to type into
            if (container.children.length <= 1) {
                row.querySelector('input').value = '';
                return;
            }
            row.remove();
        }

        // Resets the links container back to a single empty field, then fills it
        // with the given links (adding extra rows as needed). Falls back to the
        // legacy single "link" field for bookings saved before this feature.
        function setLinksInForm(links) {
            const container = document.getElementById('linksContainer');
            if (!container) return;
            container.innerHTML =
                '<div class="flex items-center gap-2">' +
                '<input type="url" name="links[]" placeholder="https://..." dir="ltr" class="text-left flex-1">' +
                '<button type="button" onclick="removeLinkField(this)" class="shrink-0 w-10 h-10 flex items-center justify-center rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors" title="حذف الرابط"><i data-lucide="x" class="w-4 h-4"></i></button>' +
                '</div>';
            const list = (links && links.length) ? links : [''];
            container.querySelector('input').value = list[0] || '';
            for (let i = 1; i < list.length; i++) addLinkField(list[i]);
            if (typeof lucide !== "undefined") refreshIcons('linksContainer');
        }

        function getLinksFromForm(form) {
            return Array.from(form.querySelectorAll('input[name="links[]"]'))
                .map(inp => inp.value.trim())
                .filter(Boolean);
        }

        // Returns the attachment links of a booking, supporting both the new
        // "links" array and the legacy single "link" string field.
        function getBookingLinks(b) {
            if (Array.isArray(b.links) && b.links.length) return b.links;
            if (b.link) return [b.link];
            return [];
        }

        // ─── Booking Images: upload, camera capture, resize/compress, lightbox ──
        let formImages = [];           // {id, data} images attached to the currently open booking form
        let lightboxImages = [];       // images shown in the current lightbox session
        let lightboxIndex = 0;

        const IMAGE_MAX_DIMENSION = 1280; // px, longest side after resize
        const IMAGE_JPEG_QUALITY  = 0.72;

        function genImageId() {
            return 'img_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
        }

        // Returns the images of a booking as a normalized {id, data} array.
        function getBookingImages(b) {
            if (!b || !Array.isArray(b.images)) return [];
            return b.images.map(img => (typeof img === 'string') ? { id: genImageId(), data: img } : img).filter(img => img && img.data);
        }

        // Resizes/compresses an image File (or a raw dataURL) down to IMAGE_MAX_DIMENSION
        // on its longest side and re-encodes it as JPEG to keep the payload small,
        // since every save re-uploads the full bookings tree to Firebase.
        function resizeImageSource(source) {
            return new Promise((resolve, reject) => {
                const finish = (dataUrl) => {
                    const img = new Image();
                    img.onload = () => {
                        let { width, height } = img;
                        if (width > IMAGE_MAX_DIMENSION || height > IMAGE_MAX_DIMENSION) {
                            if (width >= height) {
                                height = Math.round(height * (IMAGE_MAX_DIMENSION / width));
                                width  = IMAGE_MAX_DIMENSION;
                            } else {
                                width  = Math.round(width * (IMAGE_MAX_DIMENSION / height));
                                height = IMAGE_MAX_DIMENSION;
                            }
                        }
                        const canvas = document.createElement('canvas');
                        canvas.width = width; canvas.height = height;
                        const ctx = canvas.getContext('2d');
                        ctx.drawImage(img, 0, 0, width, height);
                        resolve(canvas.toDataURL('image/jpeg', IMAGE_JPEG_QUALITY));
                    };
                    img.onerror = () => reject(new Error('تعذّرت قراءة الصورة'));
                    img.src = dataUrl;
                };
                if (typeof source === 'string') {
                    finish(source);
                } else {
                    const reader = new FileReader();
                    reader.onload = () => finish(reader.result);
                    reader.onerror = () => reject(new Error('تعذّرت قراءة الملف'));
                    reader.readAsDataURL(source);
                }
            });
        }

        // Converts a base64 dataURL (as produced by resizeImageSource) into a Blob,
        // ready to upload to Firebase Storage.
        function dataUrlToBlob(dataUrl) {
            const parts = dataUrl.split(',');
            const mimeMatch = parts[0].match(/data:(.*?);base64/);
            const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
            const binary = atob(parts[1]);
            const arr = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) arr[i] = binary.charCodeAt(i);
            return new Blob([arr], { type: mime });
        }

        // Uploads a resized dataURL to Firebase Storage and returns its download URL,
        // so the bookings tree stores a short link instead of the full base64 payload.
        function uploadResizedImage(dataUrl) {
            const blob = dataUrlToBlob(dataUrl);
            const path = 'bookings/' + Date.now() + '_' + Math.random().toString(36).slice(2) + '.jpg';
            const ref = storage.ref().child(path);
            return ref.put(blob, { contentType: blob.type || 'image/jpeg' }).then(snap => snap.ref.getDownloadURL());
        }

        // True for a Firebase Storage download URL (as opposed to a legacy base64 dataURL).
        function isStorageImageUrl(url) {
            return typeof url === 'string' && /^https?:\/\//.test(url) &&
                (url.indexOf('firebasestorage') !== -1 || url.indexOf('storage.googleapis.com') !== -1);
        }

        // Best-effort delete from Storage; ignored if the file is already gone or the
        // image was never uploaded there (legacy base64 entries have nothing to delete).
        function deleteStorageImageSilently(url) {
            if (!isStorageImageUrl(url)) return;
            storage.refFromURL(url).delete().catch(() => {});
        }

        // ─── صورة الحساب (Avatar) بجانب الإيميل ───────────────────────────
        // الصورة تُرفع إلى Storage (avatars/<emailKey>.jpg) ويُحفظ رابطها في userPhotos/<emailKey>.
        // الزائر يبقى على الأيقونة الافتراضية ولا يمكنه التغيير.
        const AVATAR_SIZE = 256; // px — مربعة، وتُعرض دائرية بالـ CSS
        const AVATAR_JPEG_QUALITY = 0.85;
        let avatarListenerEmail = '';

        function avatarEnabled() {
            return !!(state.isLoggedIn && state.currentUserEmail && !isGuest());
        }
        // صور كل الحسابات (يحمّلها الأدمن فقط عند فتح نافذة المستخدمين): { emailKey: url }
        let adminUserPhotos = {};
        // المستخدم يغيّر صورته فقط، والأدمن يغيّر صورة أي حساب
        function canEditAvatarFor(email) {
            if (!avatarEnabled()) return false;
            const target = String(email || state.currentUserEmail).toLowerCase();
            return target === String(state.currentUserEmail).toLowerCase() || state.currentUserEmail === ADMIN_EMAIL;
        }
        function getCachedAvatar(email) {
            try { return localStorage.getItem('hotel_avatar_' + emailKey(email)) || ''; } catch (e) { return ''; }
        }
        function setCachedAvatar(email, url) {
            try {
                if (url) localStorage.setItem('hotel_avatar_' + emailKey(email), url);
                else localStorage.removeItem('hotel_avatar_' + emailKey(email));
            } catch (e) {}
        }
        // محتوى الدائرة: الصورة، أو أول حرف من الإيميل، أو الأيقونة الافتراضية (زائر/مستخدم ثابت)
        function accountAvatarInner() {
            if (!avatarEnabled()) return '<i data-lucide="user-circle" class="w-3.5 h-3.5 md:w-4 md:h-4"></i>';
            const url = getCachedAvatar(state.currentUserEmail);
            if (url) return '<img src="' + escapeHtml(url) + '" alt="" class="w-full h-full object-cover">';
            const letter = (state.currentUserEmail || '?').charAt(0).toUpperCase();
            return '<span class="font-black text-xs md:text-sm leading-none">' + escapeHtml(letter) + '</span>';
        }
        function updateAccountAvatarDom() {
            const el = document.getElementById('accountAvatar');
            if (el) el.innerHTML = accountAvatarInner();
            const hel = document.getElementById('hdrAccountAvatar');
            if (hel) hel.innerHTML = accountAvatarInner();
        }
        // أول اسم المستخدم (من الإيميل) للعرض تحت الصورة في الهيدر
        function accountFirstName() {
            if (isGuest()) return getGuestName() || 'زائر';
            const local = String(state.currentUserEmail || '').split('@')[0] || '';
            const first = local.split(/[._\-+0-9]+/)[0] || local;
            return first ? first.charAt(0).toUpperCase() + first.slice(1) : 'زائر';
        }
        // صورة المستخدم + أول اسمه في الهيدر (كمبيوتر وموبايل)
        function renderHeaderAccountHtml() {
            const on = avatarEnabled();
            const label = isGuest() ? (getGuestName() ? 'زائر: ' + getGuestName() : 'زائر') : (state.currentUserEmail || 'زائر');
            return `<div class="flex flex-col items-center justify-center gap-0.5 shrink-0 px-1" style="color:#fff" title="${escapeHtml(label)}">
                        <span id="hdrAccountAvatar" ${on ? 'onclick="pickAccountAvatar()" role="button" title="تغيير صورة الحساب"' : ''} class="w-8 h-8 ${on ? 'rounded-full overflow-hidden cursor-pointer ring-1 ring-white/70' : 'rounded-lg'} bg-white/20 flex items-center justify-center shrink-0">${accountAvatarInner()}</span>
                        <span class="hidden sm:block text-[11px] font-black leading-none max-w-[72px] truncate">${escapeHtml(accountFirstName())}</span>
                    </div>`;
        }
        // مزامنة صورة الحساب بين الأجهزة (اشتراك واحد لكل مستخدم)
        function ensureAvatarListener() {
            if (!CLOUD_ENABLED || !avatarEnabled()) return;
            const email = state.currentUserEmail;
            if (avatarListenerEmail === email) return;
            stopAvatarListener();
            avatarListenerEmail = email;
            db.ref('userPhotos/' + emailKey(email)).on('value', (snap) => {
                if (state.currentUserEmail !== email) return;
                const v = snap.val();
                setCachedAvatar(email, v && v.url ? v.url : '');
                updateAccountAvatarDom();
            }, (err) => { console.warn('userPhotos listener cancelled:', err && err.code); });
        }
        function stopAvatarListener() {
            if (!avatarListenerEmail) return;
            try { db.ref('userPhotos/' + emailKey(avatarListenerEmail)).off('value'); } catch (e) {}
            avatarListenerEmail = '';
        }
        // قصّ مربع من منتصف الصورة + تصغير + ضغط JPEG
        function makeAvatarDataUrl(file) {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onerror = () => reject(new Error('تعذّرت قراءة الملف'));
                reader.onload = () => {
                    const img = new Image();
                    img.onerror = () => reject(new Error('تعذّرت قراءة الصورة'));
                    img.onload = () => {
                        const side = Math.min(img.width, img.height);
                        const sx = (img.width - side) / 2, sy = (img.height - side) / 2;
                        const canvas = document.createElement('canvas');
                        canvas.width = AVATAR_SIZE; canvas.height = AVATAR_SIZE;
                        canvas.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
                        resolve(canvas.toDataURL('image/jpeg', AVATAR_JPEG_QUALITY));
                    };
                    img.src = reader.result;
                };
                reader.readAsDataURL(file);
            });
        }
        function pickAccountAvatar(targetEmail) {
            if (!canEditAvatarFor(targetEmail)) return;
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'image/*';
            input.onchange = () => {
                const f = input.files && input.files[0];
                if (f) uploadAccountAvatar(f, targetEmail);
            };
            input.click();
        }
        async function uploadAccountAvatar(file, targetEmail) {
            if (!canEditAvatarFor(targetEmail)) return;
            if (!/^image\//.test(file.type || '')) { showToast('الملف المختار ليس صورة.', 'error'); return; }
            const email = targetEmail || state.currentUserEmail;
            const isSelf = String(email).toLowerCase() === String(state.currentUserEmail).toLowerCase();
            const key = emailKey(email);
            const setBusy = (on) => { const el = isSelf ? document.getElementById('accountAvatar') : null; if (el) el.style.opacity = on ? '0.5' : ''; };
            setBusy(true);
            try {
                const blob = dataUrlToBlob(await makeAvatarDataUrl(file));
                const snap = await storage.ref().child('avatars/' + key + '.jpg').put(blob, { contentType: 'image/jpeg' });
                const baseUrl = await snap.ref.getDownloadURL();
                const url = baseUrl + (baseUrl.indexOf('?') > -1 ? '&' : '?') + 'v=' + Date.now();
                await db.ref('userPhotos/' + key).set({ url, updatedAt: new Date().toISOString() });
                if (isSelf) { setCachedAvatar(email, url); updateAccountAvatarDom(); }
                if (state.currentUserEmail === ADMIN_EMAIL) {
                    adminUserPhotos[key] = url;
                    const um = document.getElementById('usersModal');
                    if (um && !um.classList.contains('hidden')) renderUsersTable();
                }
                showToast(isSelf ? 'تم تحديث صورة الحساب ✅' : 'تم تحديث صورة ' + email + ' ✅', 'success');
            } catch (e) {
                console.error('avatar upload failed:', e);
                showToast('تعذّر رفع الصورة، حاول مرة أخرى.', 'error');
            } finally {
                setBusy(false);
            }
        }

        function triggerImageFileInput() {
            const input = document.getElementById('imageFileInput');
            if (input) input.click();
        }

        async function handleImageFilesSelected(event) {
            const files = Array.from(event.target.files || []).filter(f => f.type.startsWith('image/'));
            for (const file of files) {
                const placeholderId = genImageId();
                formImages.push({ id: placeholderId, data: '', uploading: true });
                renderImageThumbs();
                try {
                    const dataUrl = await resizeImageSource(file);
                    const url = await uploadResizedImage(dataUrl);
                    const item = formImages.find(img => img.id === placeholderId);
                    if (item) { item.data = url; item.uploading = false; }
                } catch (err) {
                    formImages = formImages.filter(img => img.id !== placeholderId);
                    alert('تعذّر تحميل إحدى الصور: ' + err.message);
                }
                renderImageThumbs();
            }
            event.target.value = ''; // allow re-selecting the same file
        }

        function setFormImages(images) {
            formImages = getBookingImages({ images: images || [] });
            renderImageThumbs();
        }

        function removeFormImage(id) {
            const img = formImages.find(x => x.id === id);
            formImages = formImages.filter(img => img.id !== id);
            renderImageThumbs();
            if (img) deleteStorageImageSilently(img.data);
        }

        function renderImageThumbs() {
            const container = document.getElementById('imageThumbsContainer');
            if (!container) return;
            container.innerHTML = formImages.map((img) => `
                <div class="relative w-20 h-20 rounded-xl overflow-hidden border border-slate-200 shadow-sm group shrink-0 ${img.uploading ? 'flex items-center justify-center bg-slate-100' : ''}">
                    ${img.uploading
                        ? '<span class="text-[10px] text-slate-400 text-center px-1">جاري الرفع...</span>'
                        : `<img src="${img.data}" onclick="openImageLightbox(formImages.filter(x=>!x.uploading).map(x=>x.data), formImages.filter(x=>!x.uploading).findIndex(x=>x.id==='${img.id}'))" class="w-full h-full object-cover cursor-zoom-in">`
                    }
                    <button type="button" onclick="removeFormImage('${img.id}')" title="حذف الصورة"
                        class="absolute top-1 left-1 w-6 h-6 flex items-center justify-center rounded-full bg-red-600/90 text-white shadow hover:bg-red-700 transition-colors">
                        <i data-lucide="x" class="w-3.5 h-3.5"></i>
                    </button>
                </div>
            `).join('') || '<p class="text-xs text-slate-400">لا توجد صور مرفقة بعد</p>';
            if (typeof lucide !== "undefined") refreshIcons('imageThumbsContainer');
        }

        // ─── Image lightbox (used both from the form and from the booking details card) ──
        // Looks up a booking by id at click-time so thumbnails don't need to embed
        // the full image list (which can be large) in the HTML.
        function openBookingImageLightbox(bookingId, index) {
            const booking = state.bookings.find(b => b.id === bookingId);
            if (!booking) return;
            openImageLightbox(getBookingImages(booking).map(img => img.data), index);
        }

        function openImageLightbox(images, index) {
            lightboxImages = images || [];
            lightboxIndex = index || 0;
            if (!lightboxImages.length) return;
            renderLightbox();
            document.getElementById('imageLightbox').classList.remove('hidden');
            if (typeof lucide !== "undefined") refreshIcons('imageLightbox');
        }

        function renderLightbox() {
            document.getElementById('lightboxImg').src = lightboxImages[lightboxIndex];
            const multi = lightboxImages.length > 1;
            document.getElementById('lightboxPrevBtn').classList.toggle('hidden', !multi);
            document.getElementById('lightboxNextBtn').classList.toggle('hidden', !multi);
            document.getElementById('lightboxCounter').textContent = multi ? (lightboxIndex + 1) + ' / ' + lightboxImages.length : '';
        }

        function lightboxNav(delta) {
            if (!lightboxImages.length) return;
            lightboxIndex = (lightboxIndex + delta + lightboxImages.length) % lightboxImages.length;
            renderLightbox();
        }

        function closeImageLightbox() {
            document.getElementById('imageLightbox').classList.add('hidden');
        }

        // Called from the attachments button when more than one link exists.
        // Toggles a dropdown of real <a target="_blank"> links instead of using
        // window.open() from JS, because some Android WebView-based apps don't
        // implement onCreateWindow()/setSupportMultipleWindows() and silently
        // block window.open() while still handling normal anchor-tag clicks.
        // Called from the attachments button when more than one link exists.
        // Uses real <a target="_blank"> links inside a dropdown instead of
        // window.open() from JS (see note on Android WebView above the old
        // implementation this replaced).
        //
        // The dropdown is temporarily moved to <body> and positioned with
        // "position: fixed" next to the button. This is necessary because the
        // booking card it lives in uses "overflow: hidden" + "transform" (for
        // its hover animation), which clips/repositions any absolutely
        // positioned child — that's why only the first attachment used to be
        // visible while the rest were clipped off.
        function toggleAttachmentDropdown(btn, evt) {
            if (evt) evt.stopPropagation();
            const dd = document.getElementById(btn.dataset.attachTarget);
            if (!dd) return;
            // Close any other open attachment dropdowns first
            document.querySelectorAll('.attachment-dropdown').forEach(el => {
                if (el !== dd) el.classList.add('hidden');
            });
            const willOpen = dd.classList.contains('hidden');
            dd.classList.toggle('hidden');
            if (willOpen) {
                document.body.appendChild(dd);
                const rect = btn.getBoundingClientRect();
                dd.style.position = 'fixed';
                dd.style.top = (rect.bottom + 6) + 'px';
                dd.style.left = rect.left + 'px';
                dd.style.minWidth = rect.width + 'px';
                // Keep the button reachable from the dropdown so outside-click
                // detection (which checks .attachment-dropdown-container) still
                // works after the dropdown has been reparented to <body>.
                dd._ownerBtn = btn;
            }
        }

        // Removes any attachment dropdowns that were reparented to <body> by
        // toggleAttachmentDropdown(). Must be called whenever the bookings
        // list that owns them is re-rendered or its modal is closed, otherwise
        // the moved elements would be orphaned in the DOM.
        function cleanupAttachmentDropdowns() {
            document.querySelectorAll('body > .attachment-dropdown').forEach(el => el.remove());
        }

        // ═══════════════════ فوتوسيشن (حجز تصوير بدون قاعة — أكتر من حجز في اليوم) ═══════════════════
        function setPsSwitch(show) {
            const b = document.getElementById('psSwitchBtn');
            if (b) b.classList.toggle('hidden', !show);
            const t = document.getElementById('tempSwitchBtn');
            if (t) t.classList.toggle('hidden', !show);
        }
        // من فورم الحجز العادي: التحويل لحجز مؤقت مع نقل الاسم والهاتف والتاريخ والقاعة
        function switchToTempHold() {
            const f = document.getElementById('globalBookingForm');
            const pre = f ? { company: f.company.value, phone: f.phone.value, date: f.dateFrom.value, dateTo: f.dateTo.value, hallId: f.hallId ? f.hallId.value : '' } : {};
            const m = document.getElementById('globalBookingModal');
            if (m && !m.classList.contains('hidden')) toggleGlobalBookingModal();
            openTempHoldEditor(pre);
        }
        // من فورم الحجز العادي: التحويل لفوتوسيشن مع نقل الاسم والهاتف والتاريخ
        function switchToPhotoshoot() {
            const f = document.getElementById('globalBookingForm');
            const pre = f ? { name: f.company.value, phone: f.phone.value, date: f.dateFrom.value } : {};
            const m = document.getElementById('globalBookingModal');
            if (m && !m.classList.contains('hidden')) toggleGlobalBookingModal();
            openPhotoshootModal(pre);
        }
        function psSetKind(kind) {
            const f = document.getElementById('photoshootForm');
            if (!f) return;
            const prep = kind === 'prep';
            f.psKind.value = prep ? 'prep' : 'floor';
            const _sub = document.getElementById('psSubtitle');
            if (_sub) _sub.textContent = prep ? 'غرفة تجهيز' : 'تصوير داخل الفندق — بدون قاعة';
            document.getElementById('psFloorOnly').classList.toggle('hidden', prep);
            document.getElementById('psPhoneWrap').classList.toggle('hidden', prep);
            document.getElementById('psRoomWrap').classList.toggle('hidden', !prep);
            const on = 'py-2.5 rounded-lg text-sm font-black transition-all bg-white text-[#6E1418] shadow';
            const off = 'py-2.5 rounded-lg text-sm font-black transition-all text-slate-500';
            document.getElementById('psKindFloor').className = prep ? off : on;
            document.getElementById('psKindPrep').className = prep ? on : off;
        }
        // ─── صور الفوتوسيشن (أرضية التصوير): نفس آلية صور الحجز (تصغير + رفع Firebase Storage) ───
        let psImages = [];            // {id, data, uploading?}
        let _psOrigUrls = [];         // صور الحجز وقت فتح النافذة (للتعديل)
        async function psHandleImageFiles(event) {
            const files = Array.from(event.target.files || []).filter(f => f.type.startsWith('image/'));
            for (const file of files) {
                const pid = genImageId();
                psImages.push({ id: pid, data: '', uploading: true });
                psRenderThumbs();
                try {
                    const dataUrl = await resizeImageSource(file);
                    const url = await uploadResizedImage(dataUrl);
                    const it = psImages.find(x => x.id === pid);
                    if (it) { it.data = url; it.uploading = false; }
                    else deleteStorageImageSilently(url); // النافذة اتقفلت أثناء الرفع
                } catch (err) {
                    psImages = psImages.filter(x => x.id !== pid);
                    alert('تعذّر تحميل إحدى الصور: ' + err.message);
                }
                psRenderThumbs();
            }
            event.target.value = '';
        }
        function psRemoveImage(id) {
            psImages = psImages.filter(x => x.id !== id); // الحذف من Storage بيتم عند الحفظ فقط
            psRenderThumbs();
        }
        function psRenderThumbs() {
            const c = document.getElementById('psImageThumbs');
            if (!c) return;
            c.innerHTML = psImages.map(img => `
                <div class="relative w-20 h-20 rounded-xl overflow-hidden border border-slate-200 shadow-sm shrink-0 ${img.uploading ? 'flex items-center justify-center bg-slate-100' : ''}">
                    ${img.uploading
                        ? '<span class="text-[10px] text-slate-400 text-center px-1">جاري الرفع...</span>'
                        : `<img src="${img.data}" onclick="openImageLightbox(psImages.filter(x=>!x.uploading).map(x=>x.data), psImages.filter(x=>!x.uploading).findIndex(x=>x.id==='${img.id}'))" class="w-full h-full object-cover cursor-zoom-in" alt="">`}
                    <button type="button" onclick="psRemoveImage('${img.id}')" title="حذف الصورة"
                        class="absolute top-1 left-1 w-6 h-6 flex items-center justify-center rounded-full bg-red-600/90 text-white shadow hover:bg-red-700 transition-colors">
                        <i data-lucide="x" class="w-3.5 h-3.5"></i>
                    </button>
                </div>`).join('') || '<p class="text-xs text-slate-400">لا توجد صور مرفقة بعد</p>';
            if (typeof lucide !== "undefined") refreshIcons('psImageThumbs');
        }
        function psRecalc() {
            const f = document.getElementById('photoshootForm');
            if (!f) return;
            const price = parseFloat(f.psPrice.value) || 0, paid = parseFloat(f.psPaid.value) || 0;
            const rem = price - paid;
            const el = document.getElementById('psRemaining');
            el.textContent = fmtEGP(Math.max(0, rem));
            el.className = 'font-black ' + (rem > 0 ? 'text-red-600' : 'text-emerald-700');
        }
        // src: حجز موجود (تعديل) أو {name, phone, date} لحجز جديد. copyOpts: نسخ حجز موجود لتاريخ جديد
        function openPhotoshootModal(src, copyOpts) {
            if (isGuest()) return;
            src = src || {};
            const isBooking = !!src.eventType;
            const f = document.getElementById('photoshootForm');
            if (!f) return;
            f.reset();
            window._psEditId = (isBooking && !copyOpts) ? src.id : null;
            const ph = (isBooking && src.photoshoot) || {};
            f.psName.value  = isBooking ? (src.companyName || '') : (src.name || '');
            f.psPhone.value = isBooking ? (src.phone || '') : (src.phone || '');
            f.psDate.value  = (copyOpts && copyOpts.newStart) ? copyOpts.newStart : (isBooking ? src.startDate : (src.date || new Date().toISOString().split('T')[0]));
            f.psPrice.value = ph.price ? ph.price : '';
            f.psPaid.value  = (isBooking && !copyOpts && ph.paid) ? ph.paid : '';
            f.psLink.value  = isBooking ? (getBookingLinks(src)[0] || '') : '';
            f.psNotes.value = isBooking ? (src.notes || '') : '';
            applyAdminNoteField(f, (isBooking && !copyOpts) ? getAdminNote(src) : '', 'psAdminNoteGroup', 'psAdminNote');
            delete f.dataset.snapBase;
            document.getElementById('photoshootTitle').textContent = window._psEditId ? 'تعديل حجز فوتوسيشن' : (copyOpts ? 'نسخ حجز فوتوسيشن' : 'حجز فوتوسيشن جديد');
            f.psRoom.value = (ph.sub === 'prep' && ph.room) ? ph.room : '';
            psSetKind(ph.sub === 'prep' ? 'prep' : 'floor');
            psImages = (isBooking && !copyOpts) ? getBookingImages(src).map(i => ({ id: i.id, data: i.data })) : []; // النسخ بيبدأ بدون صور
            _psOrigUrls = psImages.map(i => i.data);
            psRenderThumbs();
            psRecalc();
            document.getElementById('detailsModal').classList.add('hidden');
            document.getElementById('photoshootModal').classList.remove('hidden');
            if (typeof lucide !== "undefined") refreshIcons('photoshootModal');
            if (window._psEditId) { const _eid = window._psEditId; setTimeout(() => { if (window._psEditId === _eid) f.dataset.snapBase = formSnapshot(f, JSON.stringify(psImages.map(i => i.data))); }, 500); }
        }
        function closePhotoshootModal(saved) {
            const m = document.getElementById('photoshootModal');
            if (m) m.classList.add('hidden');
            window._psEditId = null;
            // إلغاء بدون حفظ: نمسح الصور اللي اترفعت في الجلسة دي بس (مش صور الحجز الأصلية)
            if (!saved) psImages.forEach(i => { if (i.data && !_psOrigUrls.includes(i.data)) deleteStorageImageSilently(i.data); });
            psImages = []; _psOrigUrls = [];
            psRenderThumbs();
        }
        function savePhotoshoot(e) {
            e.preventDefault();
            if (isGuest()) return;
            if (!ensureOnlineForSave()) return;
            if (!ensureSignedInForSave()) return;
            const f = e.target;
            const name = f.psName.value.trim();
            const date = f.psDate.value;
            if (!name) { alert('اكتب الاسم'); return; }
            if (!date) { alert('اختر التاريخ'); return; }
            const isPrep = f.psKind.value === 'prep';
            const price = isPrep ? 0 : Math.max(0, parseFloat(f.psPrice.value) || 0);
            const paid  = isPrep ? 0 : Math.max(0, parseFloat(f.psPaid.value) || 0);
            if (paid > price) { alert('المبلغ المدفوع أكبر من السعر'); return; }
            if (psImages.some(i => i.uploading)) { alert('انتظر حتى ينتهي رفع الصور ثم احفظ'); return; }
            const link = isPrep ? '' : f.psLink.value.trim();
            const editId = window._psEditId;
            const old = editId ? state.bookings.find(b => b.id === editId) : null;
            if (editId && !old) { closePhotoshootModal(); return; }
            // الملاحظة الخاصة بس اتغيّرت: نحفظها لوحدها من غير تعديل الحجز أو إشعارات
            if (old && isNotesAdmin() && f.psAdminNote && f.dataset.snapBase !== undefined) {
                const _pNow = f.psAdminNote.value.trim();
                const _pOrig = (f.dataset.psAdminNoteOrig || '').trim();
                if (_pNow !== _pOrig && formSnapshot(f, JSON.stringify(psImages.map(i => i.data))) === f.dataset.snapBase) {
                    saveAdminNote(bookingNoteKey(old), _pNow);
                    closePhotoshootModal(true);
                    showToast('تم حفظ الملاحظة الخاصة (بدون تعديل الحجز)', 'success');
                    return;
                }
            }
            if (state.currentUserEmail !== ADMIN_EMAIL && isPastDateStr(date) && (!old || old.startDate !== date)) {
                alert('عذراً، لا يمكنك إضافة حجز في يوم منصرم. هذه الصلاحية للأدمن فقط.');
                return;
            }
            const psImgs = isPrep ? [] : psImages.filter(i => i.data).map(i => ({ id: i.id, data: i.data }));
            const base = {
                hallId: PHOTO_HALL_ID, hallName: PHOTO_HALL.name,
                companyName: name, phone: isPrep ? '' : f.psPhone.value.trim(),
                startDate: date, endDate: date, startTime: '', endTime: '',
                notes: f.psNotes.value.trim(), links: link ? [link] : [],
                eventType: 'photoshoot', photoshoot: isPrep ? { sub: 'prep', room: f.psRoom.value.trim() } : { price: price, paid: paid }
            };
            const fmtD = d => d ? d.split('-').reverse().join('/') : '';
            let logType, logMsg;
            let _psNoteKey = old ? bookingNoteKey(old) : null;
            if (old) {
                const moved = old.startDate !== date;
                state.bookings = state.bookings.map(b => b.id === editId
                    ? { ...b, ...base, employee: _empName(b) || getDefaultEmployeeName(), images: psImgs, originalRange: date + ' to ' + date, _isDirty: true }
                    : b);
                logType = moved ? 'نقل' : 'تعديل';
                logMsg = moved
                    ? 'تم نقل حجز - ' + name + ' - من ' + fmtD(old.startDate) + ' إلى ' + fmtD(date)
                    : 'تم تعديل حجز - ' + name + ' - بتاريخ ' + fmtD(date);
            } else {
                const groupId = String(Date.now()) + '_' + Math.random().toString(36).slice(2);
                _psNoteKey = groupId;
                state.bookings.push({
                    ...base, id: groupId + '_d0', groupId: groupId,
                    employee: getDefaultEmployeeName(), images: psImgs,
                    createdBy: state.currentUserEmail, createdAt: new Date().toISOString(),
                    originalRange: date + ' to ' + date, _isDirty: true
                });
                logType = 'إضافة';
                logMsg = 'تم إضافة حجز - ' + name + ' - بتاريخ ' + fmtD(date);
            }
            // الإشعار ورسالة النجاح بعد تأكيد الحفظ على السيرفر (شوف _confirmBookingSavedOnServer)
            state.activityLogs.unshift({
                type: logType, company: name, hallName: PHOTO_HALL.name,
                user: state.currentUserEmail,
                date: new Date().toLocaleDateString('ar-EG'),
                time: new Date().toLocaleTimeString('ar-EG'),
                isoTimestamp: new Date().toISOString()
            });
            if (old) {
                const _psNew = state.bookings.find(b => b.id === editId);
                if (_psNew) logEditedBookingToCloud([old], [_psNew], logType);
            }
            if (isNotesAdmin() && f.psAdminNote && _psNoteKey) {
                const _pn = f.psAdminNote.value.trim();
                if (_pn !== (f.dataset.psAdminNoteOrig || '').trim()) saveAdminNote(_psNoteKey, _pn);
            }
            // صور اتشالت أثناء التعديل: نمسحها من Storage بعد الحفظ
            _psOrigUrls.forEach(u => { if (!psImgs.some(i => i.data === u)) deleteStorageImageSilently(u); });
            saveLocal();
            _confirmBookingSavedOnServer(editId || (state.bookings[state.bookings.length - 1] || {}).id, logMsg, date);
            closePhotoshootModal(true);
            render();
        }

        // ─── Global New Booking Modal ─────────────────────────────────────
        function openGlobalBookingForEdit(id, groupId, copyOpts) {
            const booking = state.bookings.find(b => b.id === id);
            if (!booking) return;
            if (booking.eventType === 'photoshoot') { openPhotoshootModal(booking, copyOpts); return; }

            // Always track the groupId (not the individual day id) for smart-merge edits
            const resolvedGroupId = groupId || booking.groupId || id;
            // في وضع النسخ لا نعدّل الحجز الأصلي: editingBookingId = null فيُحفظ كحجز جديد
            state.editingBookingId = copyOpts ? null : resolvedGroupId;
            state.confirmingTempId = null;

            const modal = document.getElementById('globalBookingModal');
            const select = document.getElementById('globalHallSelect');
            select.innerHTML = '<option value="">-- يرجى تحديد القاعة --</option>' +
                HALLS.map(h => '<option value="' + h.id + '">' + h.name + '</option>').join('');

            const form = document.getElementById('globalBookingForm');
            form.reset();

            select.value = booking.hallId;

            // Determine the full group date range to display in the form
            let startDate = booking.startDate, endDate = booking.endDate || booking.startDate;
            if (booking.originalRange && booking.originalRange.includes(' to ')) {
                const p = booking.originalRange.split(' to ');
                startDate = p[0]; endDate = p[1];
            } else {
                // Calculate range from all days in the group
                const groupDays = state.bookings
                    .filter(b => b.groupId === resolvedGroupId || b.id === resolvedGroupId)
                    .map(b => b.startDate)
                    .sort();
                if (groupDays.length > 0) {
                    startDate = groupDays[0];
                    endDate   = groupDays[groupDays.length - 1];
                }
            }

            let copyOffsetDays = 0;
            if (copyOpts && copyOpts.newStart) {
                copyOffsetDays = diffDaysDateStr(startDate, copyOpts.newStart);
                endDate   = addDaysToDateStr(endDate, copyOffsetDays);
                startDate = copyOpts.newStart;
            }

            form.querySelector('input[name="dateFrom"]').value   = startDate;
            form.querySelector('input[name="dateTo"]').value     = endDate;
            form.querySelector('input[name="timeFrom"]').value   = booking.startTime  || '';
            form.querySelector('input[name="timeTo"]').value     = booking.endTime    || '';
            form.querySelector('input[name="company"]').value    = booking.companyName|| '';
            form.querySelector('input[name="phone"]').value      = booking.phone      || '';
            bkPhonesLoad();
            form.querySelector('input[name="employee"]').value   = booking.employee   || '';
            form.querySelector('textarea[name="notes"]').value   = booking.notes      || '';
            applyAdminNoteField(form, copyOpts ? '' : getAdminNote(booking), 'adminNoteGroup', 'adminNote'); // النسخ بيبدأ بدون ملاحظة خاصة
            delete form.dataset.snapBase;
            if (!copyOpts) setTimeout(() => { if (state.editingBookingId === resolvedGroupId) form.dataset.snapBase = formSnapshot(form, JSON.stringify(formImages)); }, 500);
            setLinksInForm(getBookingLinks(booking));
            setFormImages(getBookingImages(booking));

            // إظهار قسم "نوع الحجز" للأدمن فقط عند التعديل
            const bookingTypeSectionEdit = document.getElementById('bookingTypeSection');
            if (bookingTypeSectionEdit) {
                if (!isGuest()) {
                    bookingTypeSectionEdit.classList.remove('hidden');
                } else {
                    bookingTypeSectionEdit.classList.add('hidden');
                }
            }

            document.getElementById('globalEventType').value =
                (booking.eventType === 'wedding' || booking.eventType === 'other') ? booking.eventType : 'normal';
            if (booking.eventType === 'wedding') {
                document.getElementById('weddingCalcSection').classList.remove('hidden');
                document.getElementById('otherEventMenuSection').classList.add('hidden');
                fillWeddingFormFromBooking(copyOpts ? copyWeddingForNewBooking(booking.wedding) : booking.wedding);
                fillOtherMenuFormFromBooking(null);
            } else if (booking.eventType === 'other') {
                document.getElementById('weddingCalcSection').classList.add('hidden');
                document.getElementById('otherEventMenuSection').classList.remove('hidden');
                fillWeddingFormFromBooking(null);
                fillOtherMenuFormFromBooking(copyOpts ? copyOtherMenuForNewBooking(booking.otherMenu, copyOffsetDays) : booking.otherMenu);
            } else {
                document.getElementById('weddingCalcSection').classList.add('hidden');
                document.getElementById('otherEventMenuSection').classList.add('hidden');
                fillWeddingFormFromBooking(null);
                fillOtherMenuFormFromBooking(null);
            }

            form.querySelector('button[type="submit"]').innerHTML =
                '<i data-lucide="check-circle" class="w-6 h-6 text-[#A88A45]"></i><span>' + (copyOpts ? 'حفظ الحجز المنسوخ' : 'حفظ التعديلات المطبقة') + '</span>';

            const titleEl = document.getElementById('globalModalTitle');
            if (titleEl) titleEl.textContent = copyOpts ? 'نسخ حجز — راجع التفاصيل ثم احفظ' : 'تعديل الحجز الحالي';
            setPsSwitch(false);
            modal.classList.remove('hidden');
            if(typeof lucide!=="undefined") refreshIcons('globalBookingModal');
        }

        function toggleGlobalBookingModal() {
            if (isGuest()) return;
            const modal = document.getElementById('globalBookingModal');
            if (!modal) return;

            if (modal.classList.contains('hidden')) {
                state.editingBookingId = null;
                state.confirmingTempId = null;
                const select = document.getElementById('globalHallSelect');
                select.innerHTML = '<option value="">-- يرجى تحديد القاعة --</option>' +
                    HALLS.map(h => '<option value="' + h.id + '">' + h.name + '</option>').join('');

                const today = new Date().toISOString().split('T')[0];
                const form  = document.getElementById('globalBookingForm');
                form.reset();
                select.value = '';
                form.querySelector('input[name="dateFrom"]').value = today;
                form.querySelector('input[name="dateTo"]').value   = today;
                form.querySelector('input[name="employee"]').value = getDefaultEmployeeName();
                applyAdminNoteField(form, '', 'adminNoteGroup', 'adminNote');
                delete form.dataset.snapBase;
                setLinksInForm([]);
                setFormImages([]);
                document.getElementById('globalEventType').value = 'normal';
                document.getElementById('weddingCalcSection').classList.add('hidden');
                document.getElementById('otherEventMenuSection').classList.add('hidden');
                fillWeddingFormFromBooking(null);
                fillOtherMenuFormFromBooking(null);
                form.querySelector('button[type="submit"]').innerHTML =
                    '<i data-lucide="check-circle" class="w-6 h-6 text-[#A88A45]"></i><span>حفظ بيانات الحجز</span>';
                const titleEl = document.getElementById('globalModalTitle');
                if (titleEl) titleEl.textContent = 'حجز جديد';
                setPsSwitch(true);

                modal.classList.remove('hidden');
                if(typeof lucide!=="undefined") refreshIcons('globalBookingModal');
            } else {
                state.editingBookingId = null;
                state.confirmingTempId = null;
                modal.classList.add('hidden');
                { const _sb = document.getElementById('otherStickyTotalBar'); if (_sb) _sb.classList.add('hidden'); }
            }
        }

        // ═══════════════════ حاسبة باقة الفرح — مدمجة داخل فورم الحجز ═══════════════════

        function onEventTypeChange() {
            const type = document.getElementById('globalEventType').value;
            const section = document.getElementById('weddingCalcSection');
            const otherSection = document.getElementById('otherEventMenuSection');
            if (type === 'wedding') {
                section.classList.remove('hidden');
                if (otherSection) otherSection.classList.add('hidden');
                if (!document.getElementById('weddingPackageSelect').options.length) {
                    populateWeddingPackageSelect();
                    renderWeddingExtrasInputs();
                    renderWeddingPaymentsInputs();
                    onWeddingPackageChange();
                }
                {
                    // لو السعر فاضي (حجز جديد) حمّل سعر الباقة المختارة
                    const _pp = document.getElementById('weddingPricePerPerson');
                    if (_pp && !_pp.value && !state.editingBookingId) onWeddingPackageChange();
                }
                applyWeddingFieldPermissions();
                // تفعيل كل الإضافات تلقائيًا لحجز فرح جديد (للأدمن والمستخدم؛ الكراسي تُحسب بعدد الأفراد في الحساب)
                if (section.dataset.autoApplied !== '1') {
                    document.querySelectorAll('.wedding-extra-toggle').forEach(cb => { cb.checked = true; });
                    section.dataset.autoApplied = '1';
                }
                recalcWeddingTotals();
            } else if (type === 'other') {
                section.classList.add('hidden');
                if (otherSection) {
                    otherSection.classList.remove('hidden');
                    renderOtherEventMenus(document.querySelectorAll('.other-menu-block').length ? getOtherMenusFromForm() : null);
                }
            } else {
                section.classList.add('hidden');
                if (otherSection) otherSection.classList.add('hidden');
            }
            syncOtherStickyBar();
            if (typeof lucide !== "undefined") refreshIcons('globalBookingModal');
            autosizeBookingMenuFields();
            requestAnimationFrame(autosizeBookingMenuFields);
        }

        // ═══════════════════ منيو مناسبة خاصة أخرى (عشاء / مؤتمر / حفل) — يدعم عدة منيوهات بتاريخ ووقت لكل منيو ═══════════════════

        const OTHER_DAY_NAMES = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
        function otherCardDateTitle(date) {
            if (!date) return 'بدون تاريخ';
            const p = date.split('-');
            const dow = new Date(date + 'T00:00:00Z').getUTCDay();
            return p[2] + '/' + p[1] + '/' + p[0] + ' — ' + (OTHER_DAY_NAMES[dow] || '');
        }
        function otherBlankMenu(date) {
            return { date: date || '', time: '', hallId: '', hallName: '', setMenuId: '', coffeeBreakId: '', guests: 0, pricePerPerson: 0, items: [''], notes: '' };
        }
        function otherMenuIsBlank(m) {
            return !otherMenuActive(m) && !m.time && !m.hallId && !m.setMenuId && !m.coffeeBreakId;
        }
        // كل أيام مدى الحجز (من "التاريخ من" إلى "التاريخ إلى") — بحد أقصى 90 يوم للكروت التلقائية
        function otherBookingDays() {
            const f = document.getElementById('globalBookingForm');
            if (!f) return [];
            const s = f.querySelector('input[name="dateFrom"]').value;
            const e = f.querySelector('input[name="dateTo"]').value;
            if (!s || !e || e < s) return [];
            const days = [];
            let cur = s;
            while (cur <= e && days.length < 90) { days.push(cur); cur = addDaysToDateStr(cur, 1); }
            return days;
        }

        // نوع المنيو: Coffee Break / Set Menu / منيو حر — يتحدد من الاختيار المحفوظ أو من آخر ضغطة على الأزرار
        function otherMenuKindOf(m) {
            if (m && (m._kind === 'coffee' || m._kind === 'set' || m._kind === 'free')) return m._kind;
            if (m && m.coffeeBreakId) return 'coffee';
            if (m && m.setMenuId) return 'set';
            return 'free';
        }
        function setOtherMenuKind(menuIdx, kind) {
            const menus = getOtherMenusFromForm();
            const m = menus[menuIdx];
            if (!m || otherMenuKindOf(m) === kind) return;
            m._kind = kind;
            // تغيير النوع بيشيل ربط الاختيار الجاهز فقط — الأصناف والسعر اللي اتكتبوا بيفضلوا زي ما هم
            if (kind !== 'coffee') m.coffeeBreakId = '';
            if (kind !== 'set') m.setMenuId = '';
            renderOtherEventMenus(menus);
        }
        function otherMenuBlockHtml(m, mi, numInDay, canRemove) {
            const kind = otherMenuKindOf(m);
            const hasCb = getCoffeeBreaks().length > 0, hasSet = getSetMenus().length > 0;
            const kindBtn = (k, label) => `<button type="button" onclick="setOtherMenuKind(${mi}, '${k}')" class="flex-1 text-[11px] font-black py-1.5 px-2 rounded-lg transition-colors ${kind === k ? 'bg-[#6E1418] text-white' : 'text-slate-500 hover:bg-amber-100/60'}">${label}</button>`;
            const kindTitle = kind === 'coffee' ? 'Coffee Break' : kind === 'set' ? 'Set Menu' : 'منيو';
            return `
                <div class="other-menu-block bg-amber-50/60 border border-amber-100 rounded-xl p-3.5 space-y-2.5" data-menu-idx="${mi}" data-kind="${kind}">
                    <input type="hidden" class="other-menu-date" value="${m.date || ''}">
                    <div class="flex items-center justify-between">
                        <div class="flex items-center gap-1.5 text-[11px] font-black text-[#A88A45]"><i data-lucide="utensils" class="w-3.5 h-3.5"></i> ${kindTitle}</div>
                        ${canRemove ? `
                        <button type="button" onclick="removeOtherMenuBlock(${mi})" class="p-1 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg shrink-0" title="حذف هذا المنيو">
                            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                        </button>` : ''}
                    </div>
                    ${(hasCb || hasSet) ? `
                    <div class="flex gap-1 bg-white/70 border border-amber-100 rounded-xl p-0.5">
                        ${hasCb ? kindBtn('coffee', 'Coffee Break') : ''}
                        ${hasSet ? kindBtn('set', 'Set Menu') : ''}
                        ${kindBtn('free', 'منيو حر')}
                    </div>` : ''}
                    ${kind === 'coffee' && hasCb ? `
                    <div class="input-group !mb-0">
                        <select class="other-menu-coffee" onchange="onOtherCoffeeBreakChange(${mi}, this.value)">${coffeeBreakOptionsHtml(m.coffeeBreakId || '')}</select>
                    </div>` : ''}
                    ${kind === 'set' && hasSet ? `
                    <div class="input-group !mb-0">
                        <select class="other-menu-set" onchange="onOtherSetMenuChange(${mi}, this.value)">${setMenuOptionsHtml(m.setMenuId || '')}</select>
                    </div>` : ''}
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div class="input-group !mb-0">
                            <label class="text-xs">الوقت</label>
                            <input type="time" class="other-menu-time" value="${m.time || ''}">
                        </div>
                        <div class="input-group !mb-0">
                            <label class="text-xs">القاعة</label>
                            <select class="other-menu-hall">
                                <option value="">-- نفس قاعة الحجز --</option>
                                ${HALLS.map(h => `<option value="${h.id}" ${m.hallId === h.id ? 'selected' : ''}>${h.name}</option>`).join('')}
                            </select>
                        </div>
                    </div>
                    <div class="grid grid-cols-2 gap-2">
                        <div class="input-group !mb-0">
                            <label class="text-xs">عدد الأفراد</label>
                            <input type="number" class="other-menu-guests" min="0" step="1" value="${m.guests || ''}" oninput="recalcOtherMenuTotal(${mi})">
                        </div>
                        <div class="input-group !mb-0">
                            <label class="text-xs">سعر الفرد (جنيه)</label>
                            <input type="number" class="other-menu-price" min="0" step="any" value="${m.pricePerPerson || ''}" oninput="recalcOtherMenuTotal(${mi})">
                        </div>
                    </div>
                    <div class="other-menu-total text-xs font-bold text-[#6E1418] bg-white/70 rounded-lg px-2.5 py-1.5 border border-amber-100">${otherMenuTotalLabel(m.guests || 0, m.pricePerPerson || 0, otherMenuAcTotal(m))}</div>
                    <div class="other-menu-items space-y-2">
                        ${(m.items && m.items.length ? m.items : ['']).map((item, ii) => `
                            <div class="flex items-start gap-2">
                                <textarea rows="1" class="other-menu-item flex-1 text-sm" oninput="autosizeMenuItem(this)" onkeydown="if(event.key==='Enter')event.preventDefault()" placeholder="اسم الصنف">${escapeHtml(item || '')}</textarea>
                                <button type="button" onclick="removeOtherMenuItem(${mi}, ${ii})" class="p-1.5 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg shrink-0" title="حذف الصنف">
                                    <i data-lucide="x" class="w-4 h-4"></i>
                                </button>
                            </div>
                        `).join('')}
                    </div>
                    <button type="button" onclick="addOtherMenuItem(${mi})" class="text-xs font-bold text-[#A88A45] hover:text-[#8f753a] flex items-center gap-1">
                        <i data-lucide="plus" class="w-3.5 h-3.5"></i> إضافة صنف
                    </button>
                    ${otherMenuAcFormHtml(m, mi, kind === 'free')}
                    <textarea class="other-menu-block-notes" rows="2" placeholder="أي تفاصيل إضافية عن هذا المنيو...">${escapeHtml(m.notes || '')}</textarea>
                </div>`;
        }

        // ═══════════════════ منيو Green House (ألاكارت) ═══════════════════
        // البيانات بتتحمّل من greenhouse_data.js (نفس فولدر Restaevents.html على GitHub Pages) — نفس الملف اللي صفحة المنيو بتقرأ منه،
        // فأي تعديل أسعار هناك بيظهر هنا تلقائيًا. الحجز بياخد نسخة من السعر وقت الاختيار.
        let _ghPromise = null;
        function loadGreenhouseMenu() {
            if (typeof MENU_SECTIONS !== 'undefined' && Array.isArray(MENU_SECTIONS)) return Promise.resolve(MENU_SECTIONS);
            if (_ghPromise) return _ghPromise;
            _ghPromise = new Promise((resolve, reject) => {
                const s = document.createElement('script');
                s.src = 'greenhouse_data.js?t=' + Math.floor(Date.now() / 60000);
                s.onload = () => (typeof MENU_SECTIONS !== 'undefined' && Array.isArray(MENU_SECTIONS)) ? resolve(MENU_SECTIONS) : reject(new Error('no data'));
                s.onerror = () => reject(new Error('load failed'));
                document.head.appendChild(s);
            }).catch(e => { _ghPromise = null; throw e; });
            return _ghPromise;
        }
        // ═══════════════════ قائمة المشروبات ═══════════════════
        // beverage-menu-data.js بيستخدم نفس اسم المتغير MENU_SECTIONS بتاع Green House،
        // عشان كده بنحمّله جوه iframe مخفي (نطاق منفصل) وناخد نسخة من البيانات — من غير أي تعديل في الملف.
        let _bevPromise = null;
        function loadBeverageMenu() {
            if (_bevPromise) return _bevPromise;
            _bevPromise = new Promise((resolve, reject) => {
                const frame = document.createElement('iframe');
                frame.style.display = 'none';
                document.body.appendChild(frame);
                const doc = frame.contentDocument;
                const done = (err, data) => { frame.remove(); err ? reject(err) : resolve(data); };
                const s = doc.createElement('script');
                s.src = new URL('beverage-menu-data.js?t=' + Math.floor(Date.now() / 60000), document.baseURI).href;
                s.onload = () => {
                    const read = doc.createElement('script');
                    read.textContent = 'window.__bev = JSON.stringify(MENU_SECTIONS);';
                    doc.head.appendChild(read);
                    const json = frame.contentWindow.__bev;
                    json ? done(null, JSON.parse(json)) : done(new Error('no data'));
                };
                s.onerror = () => done(new Error('load failed'));
                doc.head.appendChild(s);
            }).catch(e => { _bevPromise = null; throw e; });
            return _bevPromise;
        }
        function ghItemKey(sec, it) { return String(sec.id) + '|' + String(it.en || it.ar || '').trim(); }
        function ghDescHtml(t) { return escapeHtml(String(t || '')).replace(/\n/g, '<br>'); }

        function otherMenuTotalLabel(g, p, ac) {
            const per = (Number(g) || 0) * (Number(p) || 0);
            return 'الإجمالي: ' + fmtEGP(per + (Number(ac) || 0)) + (ac > 0 ? ` (الأفراد ${fmtEGP(per)} + ألاكارت ${fmtEGP(ac)})` : '');
        }
        function otherMenuAcFromBlock(block) {
            const el = block && block.querySelector('.other-menu-ac');
            if (!el || !el.value) return 0;
            try { return otherMenuAcTotal({ alacarte: JSON.parse(el.value) }); } catch (e) { return 0; }
        }
        // أصناف المشروبات بتتخزن مع الألاكارت ومفتاحها بيبدأ بـ bev|
        function isBevItem(x) { return String(x.key || '').indexOf('bev|') === 0; }
        // الأصناف اللي ليها سعرين (زجاجة / كأس) بتتحول لصنفين عشان تتختار كل واحدة لوحدها
        function bevPickSections(sections) {
            return sections.map(sec => {
                const cols = sec.columns || [];
                const items = [];
                (sec.items || []).forEach(it => {
                    if (it.price2 === undefined || it.price2 === null) { items.push(it); return; }
                    [it.price, it.price2].forEach((price, i) => {
                        const c = cols[i] || {};
                        items.push({ ar: `${it.ar} (${c.ar || i + 1})`, en: `${it.en} (${c.en || i + 1})`, price: price });
                    });
                });
                return { id: sec.en || sec.ar, ar: sec.ar, en: sec.en, items: items };
            });
        }
        function otherMenuAcFormHtml(m, mi, canAdd) {
            const ac = otherMenuAc(m);
            if (!ac.length && !canAdd) return '';
            const stepBtn = 'w-9 h-9 shrink-0 flex items-center justify-center rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-black text-lg leading-none';
            // سطرين: اسم الصنف بعرض الكارت كله، وتحته السعر والعدد والإجمالي (أوضح على الموبايل)
            const rows = ac.map((x, ai) => `
                <div class="bg-white/80 border border-amber-100 rounded-xl px-3 py-2 space-y-1.5">
                    <div class="flex items-start gap-2">
                        <span class="flex-1 min-w-0 text-sm font-black text-slate-800 leading-relaxed" dir="auto" style="overflow-wrap:anywhere">${escapeHtml(x.ar || x.en || '')}</span>
                        <button type="button" onclick="otherAcRemove(${mi},${ai})" class="p-1.5 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg shrink-0" title="حذف الصنف"><i data-lucide="x" class="w-4 h-4"></i></button>
                    </div>
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-xs font-bold text-slate-500 whitespace-nowrap">${fmtEGP(x.price)}</span>
                        <div class="flex items-center gap-1.5">
                            <button type="button" onclick="otherAcQty(${mi},${ai},-1)" class="${stepBtn}">−</button>
                            <span class="text-sm font-black w-6 text-center">${Number(x.qty) || 1}</span>
                            <button type="button" onclick="otherAcQty(${mi},${ai},1)" class="${stepBtn}">+</button>
                        </div>
                        <span class="text-sm font-black text-[#6E1418] whitespace-nowrap text-left">${fmtEGP((Number(x.price) || 0) * (Number(x.qty) || 0))}</span>
                    </div>
                </div>`).join('');
            return `<div class="other-menu-ac-wrap space-y-1.5">
                <input type="hidden" class="other-menu-ac" value="${escapeHtml(JSON.stringify(ac))}">
                ${ac.length ? `<div class="text-[11px] font-black text-[#A88A45] flex items-center gap-1"><i data-lucide="leaf" class="w-3.5 h-3.5"></i> الألاكارت والمشروبات</div>${rows}
                <div class="flex justify-between text-xs font-black text-[#6E1418] px-1"><span>إجمالي الألاكارت والمشروبات</span><span>${fmtEGP(otherMenuAcTotal({ alacarte: ac }))}</span></div>` : ''}
                ${canAdd ? `<div class="grid grid-cols-2 gap-2">
                    <button type="button" onclick="openGhPicker(${mi})" class="inline-flex items-center justify-center gap-1.5 text-xs font-bold text-emerald-700 hover:text-white hover:bg-emerald-700 bg-emerald-50 px-2 py-2.5 rounded-lg transition-colors border border-emerald-200"><i data-lucide="leaf" class="w-3.5 h-3.5"></i> ${ac.some(x => !isBevItem(x)) ? 'منيو الألاكارت' : 'اختيار من الألاكارت'}</button>
                    <button type="button" onclick="openGhPicker(${mi}, 'beverage')" class="inline-flex items-center justify-center gap-1.5 text-xs font-bold text-rose-700 hover:text-white hover:bg-rose-700 bg-rose-50 px-2 py-2.5 rounded-lg transition-colors border border-rose-200"><i data-lucide="wine" class="w-3.5 h-3.5"></i> ${ac.some(isBevItem) ? 'منيو المشروبات' : 'اختيار من المشروبات'}</button>
                </div>` : ''}
            </div>`;
        }
        function otherAcQty(mi, ai, d) {
            const menus = getOtherMenusFromForm();
            const m = menus[mi];
            if (!m || !m.alacarte || !m.alacarte[ai]) return;
            m.alacarte[ai].qty = Math.max(1, (Number(m.alacarte[ai].qty) || 1) + d);
            m.total = (Number(m.guests) || 0) * (Number(m.pricePerPerson) || 0) + otherMenuAcTotal(m);
            renderOtherEventMenus(menus);
        }
        function otherAcRemove(mi, ai) {
            const menus = getOtherMenusFromForm();
            const m = menus[mi];
            if (!m || !m.alacarte || !m.alacarte[ai]) return;
            m.alacarte.splice(ai, 1);
            if (!m.alacarte.length) delete m.alacarte;
            m.total = (Number(m.guests) || 0) * (Number(m.pricePerPerson) || 0) + otherMenuAcTotal(m);
            renderOtherEventMenus(menus);
        }

        // ─── نافذة اختيار أصناف الألاكارت لمنيو معيّن ───
        let _ghPick = null;
        function openGhPicker(mi, kind) {
            const bev = kind === 'beverage';
            const menus = getOtherMenusFromForm();
            const m = menus[mi];
            if (!m) return;
            const old = document.getElementById('ghPickerDialog');
            if (old) old.remove();
            _ghPick = { mi: mi, bev: bev, qty: new Map(), ext: new Map(), flat: [] };
            otherMenuAc(m).forEach(x => { _ghPick.qty.set(x.key, Number(x.qty) || 0); _ghPick.ext.set(x.key, x); });
            const ov = document.createElement('div');
            ov.id = 'ghPickerDialog';
            ov.className = 'fixed inset-0 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-3';
            ov.style.zIndex = '210';
            ov.setAttribute('dir', 'rtl');
            ov.innerHTML = `<div class="bg-white text-slate-800 rounded-2xl shadow-2xl w-full max-w-md flex flex-col" style="max-height:90vh">
                <div class="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
                    <div class="font-black text-[#6E1418] text-sm flex items-center gap-1.5"><i data-lucide="${bev ? 'wine' : 'leaf'}" class="w-4 h-4"></i> ${bev ? 'المشروبات' : 'الألاكارت'}</div>
                    <button type="button" onclick="ghPickClose()" class="w-8 h-8 flex items-center justify-center rounded-full bg-slate-50 hover:bg-slate-200"><i data-lucide="x" class="w-4 h-4 text-slate-500"></i></button>
                </div>
                <div id="ghPickBody" class="flex-1 overflow-y-auto"><div class="mv-empty" style="text-align:center;font-size:12px;color:#94a3b8;font-weight:700;padding:24px 0">جاري تحميل المنيو...</div></div>
                <div class="px-4 py-3 border-t border-slate-100 flex items-center gap-2">
                    <div class="flex-1 text-xs font-black text-[#6E1418]">الإجمالي: <span id="ghPickTotal">${fmtEGP(0)}</span></div>
                    <button type="button" onclick="ghPickConfirm()" class="text-sm font-bold text-white bg-[#6E1418] hover:bg-[#561013] px-4 py-2 rounded-xl">تأكيد</button>
                    <button type="button" onclick="ghPickClose()" class="text-sm font-bold text-slate-600 hover:bg-slate-100 px-3 py-2 rounded-xl">إلغاء</button>
                </div>
            </div>`;
            ov.addEventListener('click', ev => { if (ev.target === ov) ghPickClose(); });
            document.body.appendChild(ov);
            if (typeof lucide !== 'undefined') refreshIcons('ghPickerDialog');
            const pick = _ghPick;
            (bev ? loadBeverageMenu().then(bevPickSections) : loadGreenhouseMenu()).then(sections => {
                if (_ghPick !== pick || !document.getElementById('ghPickBody')) return;
                ghPickRender(sections);
            }).catch(() => {
                if (_ghPick !== pick) return;
                ghPickClose();
                showToast(`تعذّر تحميل ${bev ? 'المشروبات' : 'الألاكارت'} — تأكد من الاتصال وإن ${bev ? 'beverage-menu-data.js' : 'greenhouse_data.js'} بجانب Restaevents.html`, 'error');
            });
        }
        function ghPickRender(sections) {
            const body = document.getElementById('ghPickBody');
            if (!body) return;
            const flat = _ghPick.flat = [];
            const secsHtml = sections.map(sec => {
                const rows = (sec.items || []).map(it => {
                    const idx = flat.length;
                    const key = (_ghPick.bev ? 'bev|' : '') + ghItemKey(sec, it);
                    flat.push({ key: key, sec: sec, it: it });
                    const q = _ghPick.qty.get(key) || 0;
                    const q2 = [it.ar, it.en, it.descAr, it.descEn].join(' ').toLowerCase();
                    return `<div class="gh-row flex items-center gap-2 px-3 py-2 border-b border-slate-100" data-i="${idx}" data-q="${escapeHtml(q2)}">
                        <div class="flex-1 min-w-0">
                            <div class="text-[13px] font-black text-slate-800" style="overflow-wrap:anywhere">${escapeHtml(it.ar || it.en)}</div>
                            <div class="text-[10.5px] font-bold text-slate-400" dir="ltr" style="text-align:right">${escapeHtml(String(it.en || '').trim())}</div>
                        </div>
                        <div class="text-xs font-black text-[#6E1418] shrink-0">${fmtEGP(it.price)}</div>
                        <button type="button" data-act="dec" data-i="${idx}" class="w-7 h-7 shrink-0 flex items-center justify-center rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 font-black">−</button>
                        <span class="gh-qty text-sm font-black w-5 text-center ${q > 0 ? 'text-[#6E1418]' : 'text-slate-300'}">${q}</span>
                        <button type="button" data-act="inc" data-i="${idx}" class="w-7 h-7 shrink-0 flex items-center justify-center rounded-lg bg-[#6E1418] text-white hover:opacity-90 font-black">+</button>
                    </div>`;
                }).join('');
                return `<div class="gh-sec" data-sec="${escapeHtml(sec.id)}"><div class="gh-sec-title px-3 py-1.5 text-[11px] font-black text-[#A88A45] bg-slate-50 border-b border-slate-100 sticky" style="top:54px">${escapeHtml(sec.ar || '')} · ${escapeHtml(sec.en || '')}</div>${rows}</div>`;
            }).join('');
            body.innerHTML = `<div class="p-2.5 border-b border-slate-100 sticky top-0 bg-white z-10"><input type="search" id="ghPickSearch" placeholder="بحث في المنيو..." class="w-full text-sm rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 outline-none focus:border-[#A88A45]"></div>${secsHtml}<div id="ghPickNone" class="hidden mv-empty" style="text-align:center;font-size:12px;color:#94a3b8;font-weight:700;padding:16px 0">لا توجد نتائج</div>`;
            body.onclick = ev => {
                const btn = ev.target.closest && ev.target.closest('button[data-act]');
                if (!btn || !_ghPick) return;
                const f = _ghPick.flat[+btn.dataset.i];
                if (!f) return;
                const cur = _ghPick.qty.get(f.key) || 0;
                const next = Math.max(0, cur + (btn.dataset.act === 'inc' ? 1 : -1));
                _ghPick.qty.set(f.key, next);
                const row = btn.closest('.gh-row');
                const qEl = row && row.querySelector('.gh-qty');
                if (qEl) { qEl.textContent = next; qEl.classList.toggle('text-[#6E1418]', next > 0); qEl.classList.toggle('text-slate-300', next === 0); }
                ghPickUpdateTotal();
            };
            const si = document.getElementById('ghPickSearch');
            if (si) si.addEventListener('input', () => {
                const q = si.value.trim().toLowerCase();
                let any = false;
                body.querySelectorAll('.gh-sec').forEach(sec => {
                    let n = 0;
                    sec.querySelectorAll('.gh-row').forEach(r => { const hit = !q || r.dataset.q.indexOf(q) !== -1; r.classList.toggle('hidden', !hit); if (hit) n++; });
                    sec.classList.toggle('hidden', n === 0);
                    if (n) any = true;
                });
                const none = document.getElementById('ghPickNone');
                if (none) none.classList.toggle('hidden', any);
            });
            ghPickUpdateTotal();
        }
        function ghPickItems() {
            if (!_ghPick) return [];
            const out = [];
            const seen = new Set();
            _ghPick.flat.forEach(f => {
                seen.add(f.key);
                const qty = _ghPick.qty.get(f.key) || 0;
                if (qty > 0) out.push({ key: f.key, ar: f.it.ar || '', en: String(f.it.en || '').trim(), price: Number(f.it.price) || 0, qty: qty });
            });
            // أصناف اتحفظت قبل كده ومبقتش موجودة في المنيو الحالي: نحتفظ بيها بنفس سعرها
            _ghPick.ext.forEach((x, key) => { const qty = _ghPick.qty.get(key) || 0; if (!seen.has(key) && qty > 0) out.push(Object.assign({}, x, { qty: qty })); });
            return out;
        }
        function ghPickUpdateTotal() {
            const el = document.getElementById('ghPickTotal');
            if (el) el.textContent = fmtEGP(ghPickItems().filter(x => isBevItem(x) === _ghPick.bev).reduce((s, x) => s + x.price * x.qty, 0));
        }
        function ghPickClose() {
            const ov = document.getElementById('ghPickerDialog');
            if (ov) ov.remove();
            _ghPick = null;
        }
        function ghPickConfirm() {
            if (!_ghPick) return;
            const items = ghPickItems();
            const mi = _ghPick.mi;
            ghPickClose();
            const menus = getOtherMenusFromForm();
            const m = menus[mi];
            if (!m) return;
            if (items.length) m.alacarte = items; else delete m.alacarte;
            m.total = (Number(m.guests) || 0) * (Number(m.pricePerPerson) || 0) + otherMenuAcTotal(m);
            renderOtherEventMenus(menus);
        }

        // كارت لكل يوم في مدى الحجز (يتولد تلقائيًا). التخزين لسه نفس الشكل: قايمة منيوهات، كل منيو بتاريخه.
        function renderOtherEventMenus(menus) {
            const container = document.getElementById('otherEventMenusContainer');
            if (!container) return;
            if (menus == null) otherOpenDay = null; // فورم جديد: يفتح أول يوم
            const days = otherBookingDays();
            const dayMap = new Map(days.map(d => [d, []]));
            const orphanMap = new Map();
            (menus || []).forEach(src => {
                const m = Object.assign({}, src);
                // المنيوهات القديمة بدون تاريخ تروح لأول يوم
                if (!m.date && days.length) m.date = days[0];
                if (dayMap.has(m.date)) { dayMap.get(m.date).push(m); return; }
                // منيو فاضي خارج المدى مالوش لازمة، أما اللي فيه بيانات فيفضل ظاهر عشان ما يضيعش
                if (days.length && otherMenuIsBlank(m)) return;
                const k = m.date || '';
                if (!orphanMap.has(k)) orphanMap.set(k, []);
                orphanMap.get(k).push(m);
            });
            days.forEach(d => { if (!dayMap.get(d).length) dayMap.get(d).push(otherBlankMenu(d)); });
            const orphanKeys = Array.from(orphanMap.keys()).sort((a, b) => (a === '') - (b === '') || (a < b ? -1 : a > b ? 1 : 0));

            let mi = 0;
            const cardHtml = (date, list, isOrphan) => {
                const blocks = list.map((m, k) => otherMenuBlockHtml(m, mi++, k + 1, isOrphan || list.length > 1)).join('');
                const dayTotal = list.reduce((s, m) => s + (Number(m.guests) || 0) * (Number(m.pricePerPerson) || 0) + otherMenuAcTotal(m), 0);
                return `
                <div class="other-day-card rounded-2xl border-2 border-[#A88A45]/40 bg-white overflow-hidden" data-day="${date}">
                    <button type="button" onclick="toggleOtherDayCard('${date}')" class="other-day-head w-full flex items-center justify-between gap-2 bg-[#6E1418] text-white px-4 py-2.5 text-right">
                        <span class="flex items-center gap-2 font-black text-sm"><i data-lucide="calendar-days" class="w-4 h-4"></i> ${otherCardDateTitle(date)}</span>
                        <span class="flex items-center gap-2">
                            ${isOrphan ? '<span class="text-[10px] font-bold bg-white/20 rounded-full px-2 py-0.5">خارج مدى الحجز</span>' : ''}
                            <span class="other-day-head-total text-xs font-black bg-white/20 rounded-full px-2.5 py-0.5">${fmtEGP(dayTotal)}</span>
                            <i data-lucide="chevron-down" class="other-day-chevron w-4 h-4" style="transition:transform .2s"></i>
                        </span>
                    </button>
                    <div class="other-day-body p-3 space-y-3">
                        ${blocks}
                        <div class="flex flex-wrap items-center gap-2">
                            <button type="button" onclick="addOtherMenuToDay('${date}')" class="inline-flex items-center gap-1.5 text-xs font-bold text-[#6E1418] hover:text-white hover:bg-[#6E1418] bg-[#6E1418]/5 px-3 py-1.5 rounded-lg transition-colors border border-[#6E1418]/10">
                                <i data-lucide="plus" class="w-3.5 h-3.5"></i> + منيو
                            </button>
                            <button type="button" onclick="toggleOtherCopyPanel('${date}')" class="inline-flex items-center gap-1.5 text-xs font-bold text-[#A88A45] hover:text-white hover:bg-[#A88A45] bg-[#A88A45]/5 px-3 py-1.5 rounded-lg transition-colors border border-[#A88A45]/30">
                                <i data-lucide="copy" class="w-3.5 h-3.5"></i> نسخ من يوم تاني
                            </button>
                        </div>
                        <div class="other-copy-panel hidden rounded-xl border border-[#A88A45]/30 bg-amber-50/60 p-3 space-y-2"></div>
                        <div class="flex justify-between text-xs font-black text-[#6E1418] bg-amber-50/60 rounded-lg px-3 py-2 border border-amber-100"><span>إجمالي اليوم</span><span class="other-day-total-val">${fmtEGP(dayTotal)}</span></div>
                    </div>
                </div>`;
            };

            let html = days.map(d => cardHtml(d, dayMap.get(d), false)).join('');
            html += orphanKeys.map(k => cardHtml(k, orphanMap.get(k), true)).join('');
            if (!html) html = '<div class="text-xs font-bold text-slate-400 text-center py-4">حدد تاريخ الحجز (من / إلى) عشان تظهر كروت الأيام</div>';
            container.innerHTML = html;
            container.dataset.rangeStart = days.length ? days[0] : '';
            container.dataset.rangeLen = String(days.length);
            { const _f = document.getElementById('globalBookingForm');
              if (_f) { container.dataset.prevFrom = _f.querySelector('input[name="dateFrom"]').value; container.dataset.prevTo = _f.querySelector('input[name="dateTo"]').value; } }
            if (typeof lucide !== "undefined") refreshIcons('otherEventMenusContainer');
            applyOtherOpenState();
            autosizeBookingMenuFields();
            recalcOtherPayments();
        }

        // ─── فتح/قفل كروت الأيام: كارت واحد مفتوح (اللي بشتغل عليه)، والباقي سطر واحد: التاريخ + إجمالي اليوم ───
        // null = أول يوم مفتوح (الافتراضي)، '__none__' = الكل مقفول، غير كده = تاريخ الكارت المفتوح
        let otherOpenDay = null;
        function applyOtherOpenState() {
            const cards = Array.from(document.querySelectorAll('#otherEventMenusContainer .other-day-card'));
            if (!cards.length) return;
            if (otherOpenDay !== '__none__' && !cards.some(c => c.dataset.day === otherOpenDay)) otherOpenDay = cards[0].dataset.day;
            cards.forEach(c => {
                const isOpen = c.dataset.day === otherOpenDay;
                const body = c.querySelector('.other-day-body');
                const headTotal = c.querySelector('.other-day-head-total');
                const chev = c.querySelector('.other-day-chevron');
                if (body) body.classList.toggle('hidden', !isOpen);
                if (headTotal) headTotal.classList.toggle('hidden', isOpen);
                if (chev) chev.style.transform = isOpen ? 'rotate(180deg)' : '';
            });
            autosizeBookingMenuFields();
            requestAnimationFrame(autosizeBookingMenuFields);
        }
        function toggleOtherDayCard(date) {
            otherOpenDay = (otherOpenDay === date) ? '__none__' : date;
            applyOtherOpenState();
        }

        // ─── نسخ منيوهات يوم لآخر (نفس منطق copyOtherMenuForNewBooking: نسخة عميقة + إزاحة التاريخ) ───
        function otherDaysWithMenus(excludeDate) {
            const by = new Map();
            getOtherMenusFromForm().forEach(m => {
                if (otherMenuIsBlank(m) || m.date === excludeDate) return;
                if (!by.has(m.date)) by.set(m.date, []);
                by.get(m.date).push(m);
            });
            return Array.from(by.entries()).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
        }
        function toggleOtherCopyPanel(date) {
            const card = document.querySelector(`#otherEventMenusContainer .other-day-card[data-day="${date}"]`);
            const panel = card && card.querySelector('.other-copy-panel');
            if (!panel) return;
            if (!panel.classList.contains('hidden')) { panel.classList.add('hidden'); return; }
            const srcDays = otherDaysWithMenus(date);
            if (!srcDays.length) { showToast('مفيش منيوهات في أيام تانية تنسخ منها', 'error'); return; }
            panel.innerHTML = `
                <div class="input-group !mb-0">
                    <label class="text-xs">انسخ منيوهات يوم</label>
                    <select class="other-copy-src">
                        ${srcDays.map(([d, list]) => `<option value="${d}">${otherCardDateTitle(d)} — ${list.length} منيو — ${fmtEGP(list.reduce((t, m) => t + otherMenuTotalOf(m), 0))}</option>`).join('')}
                    </select>
                </div>
                <div class="flex items-center gap-2">
                    <button type="button" onclick="copyOtherDayMenus('${date}')" class="text-xs font-bold text-white bg-[#6E1418] hover:bg-[#561013] px-3 py-1.5 rounded-lg">نسخ</button>
                    <button type="button" onclick="toggleOtherCopyPanel('${date}')" class="text-xs font-bold text-slate-500 hover:text-slate-700 px-3 py-1.5 rounded-lg">إلغاء</button>
                </div>`;
            panel.classList.remove('hidden');
        }
        function copyOtherDayMenus(targetDate) {
            const card = document.querySelector(`#otherEventMenusContainer .other-day-card[data-day="${targetDate}"]`);
            const sel = card && card.querySelector('.other-copy-src');
            const srcDate = sel ? sel.value : '';
            if (!srcDate) { showToast('اختر اليوم اللي هتنسخ منه', 'error'); return; }
            const menus = getOtherMenusFromForm();
            const src = menus.filter(m => m.date === srcDate && !otherMenuIsBlank(m));
            if (!src.length) { showToast('اليوم ده مفيهوش منيوهات', 'error'); return; }
            const existing = menus.filter(m => m.date === targetDate && !otherMenuIsBlank(m));
            if (existing.length && !confirm(`يوم ${otherDayLabel(targetDate)} فيه ${existing.length} منيو.\nالنسخ هيمسحهم ويحل محلهم منيوهات يوم ${otherDayLabel(srcDate)}.\nتكمل؟`)) return;
            const off = diffDaysDateStr(srcDate, targetDate);
            const copies = src.map(m => {
                const c = JSON.parse(JSON.stringify(m));
                if (c.date) c.date = addDaysToDateStr(c.date, off);
                return c;
            });
            const rest = menus.filter(m => m.date !== targetDate);
            otherOpenDay = targetDate;
            renderOtherEventMenus(rest.concat(copies));
            showToast(`تم نسخ ${copies.length} منيو من يوم ${otherDayLabel(srcDate)}`);
        }

        function recalcOtherDayTotals() {
            document.querySelectorAll('#otherEventMenusContainer .other-day-card').forEach(card => {
                let t = 0;
                card.querySelectorAll('.other-menu-block').forEach(b => {
                    const g = b.querySelector('.other-menu-guests'), p = b.querySelector('.other-menu-price');
                    t += (g ? (parseFloat(g.value) || 0) : 0) * (p ? (parseFloat(p.value) || 0) : 0) + otherMenuAcFromBlock(b);
                });
                const el = card.querySelector('.other-day-total-val');
                if (el) el.textContent = fmtEGP(t);
                const hd = card.querySelector('.other-day-head-total');
                if (hd) hd.textContent = fmtEGP(t);
            });
        }

        // حوار تأكيد: أيام اتشالت من مدى الحجز وفيها منيوهات — لكل يوم تختار النقل ليوم تاني أو المسح (مفيش مسح بصمت)
        function otherAskRemovedDays(groups, days) {
            return new Promise(resolve => {
                const old = document.getElementById('otherRemovedDaysDialog');
                if (old) old.remove();
                const nearest = d => days.slice().sort((x, y) => Math.abs(diffDaysDateStr(d, x)) - Math.abs(diffDaysDateStr(d, y)))[0];
                const rows = groups.map(([d, list], gi) => `
                    <div class="space-y-1.5 bg-amber-50/60 border border-amber-100 rounded-xl p-3">
                        <div class="text-xs font-black text-[#6E1418]">${otherCardDateTitle(d)} — ${list.length} منيو — ${fmtEGP(list.reduce((t, m) => t + otherMenuTotalOf(m), 0))}</div>
                        <select data-gi="${gi}" class="other-removed-choice w-full text-sm">
                            ${days.map(x => `<option value="${x}" ${x === nearest(d) ? 'selected' : ''}>نقل المنيوهات إلى ${otherCardDateTitle(x)}</option>`).join('')}
                            <option value="__delete__">مسح منيوهات هذا اليوم</option>
                        </select>
                    </div>`).join('');
                const ov = document.createElement('div');
                ov.id = 'otherRemovedDaysDialog';
                ov.className = 'fixed inset-0 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4';
                ov.style.zIndex = '200';
                ov.setAttribute('dir', 'rtl');
                ov.innerHTML = `
                    <div class="bg-white text-slate-800 rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto p-5 space-y-3">
                        <div class="font-black text-[#6E1418] text-base">أيام اتشالت من مدى الحجز وفيها منيوهات</div>
                        <div class="text-xs text-slate-500">اختار لكل يوم: نقل المنيوهات ليوم تاني، أو مسحها. مفيش حاجة هتتمسح غير بتأكيدك.</div>
                        ${rows}
                        <div class="flex items-center gap-2 pt-1">
                            <button type="button" class="other-removed-ok text-sm font-bold text-white bg-[#6E1418] hover:bg-[#561013] px-4 py-2 rounded-xl">تأكيد</button>
                            <button type="button" class="other-removed-cancel text-sm font-bold text-slate-600 hover:bg-slate-100 px-4 py-2 rounded-xl">إلغاء التغيير</button>
                        </div>
                    </div>`;
                document.body.appendChild(ov);
                const done = v => { ov.remove(); resolve(v); };
                ov.querySelector('.other-removed-cancel').onclick = () => done(null);
                ov.querySelector('.other-removed-ok').onclick = () => {
                    const choice = {};
                    ov.querySelectorAll('.other-removed-choice').forEach(sel => { choice[groups[+sel.dataset.gi][0]] = sel.value; });
                    const dels = groups.filter(([d]) => choice[d] === '__delete__');
                    if (dels.length) {
                        const n = dels.reduce((t, [, l]) => t + l.length, 0);
                        if (!confirm(`هيتمسح ${n} منيو نهائيًا (${dels.map(([d]) => otherDayLabel(d)).join('، ')}).\nتأكيد المسح؟`)) return;
                    }
                    done(choice);
                };
            });
        }

        // لما تتغير "التاريخ من/إلى": الكروت تتولد من جديد (اليوم الجديد = كارت فاضي)، ولو المدى اتزاح بنفس عدد الأيام المنيوهات تتزاح معاه.
        // اليوم اللي اتشال وفيه منيوهات: حوار تأكيد (نقل/مسح/إلغاء) — الإلغاء يرجّع التواريخ القديمة.
        let otherDateChangeBusy = false;
        document.addEventListener('change', async function (e) {
            const t = e.target;
            if (!t || !t.matches || !t.matches('#globalBookingForm input[name="dateFrom"], #globalBookingForm input[name="dateTo"]')) return;
            if (otherDateChangeBusy) return;
            const typeEl = document.getElementById('globalEventType');
            if (!typeEl || typeEl.value !== 'other') return;
            const container = document.getElementById('otherEventMenusContainer');
            if (!container) return;
            const days = otherBookingDays();
            if (!days.length) return;
            let menus = getOtherMenusFromForm();
            const oldStart = container.dataset.rangeStart || '';
            const oldLen = parseInt(container.dataset.rangeLen || '0', 10);
            let newOpen = otherOpenDay;
            if (oldStart && oldLen === days.length && oldStart !== days[0]) {
                const off = diffDaysDateStr(oldStart, days[0]);
                menus = menus.map(m => m.date ? Object.assign({}, m, { date: addDaysToDateStr(m.date, off) }) : m);
                if (newOpen && newOpen !== '__none__') newOpen = addDaysToDateStr(newOpen, off);
            }
            const inRange = new Set(days);
            const lostMap = new Map();
            menus.forEach(m => {
                if (!m.date || inRange.has(m.date) || otherMenuIsBlank(m)) return;
                if (!lostMap.has(m.date)) lostMap.set(m.date, []);
                lostMap.get(m.date).push(m);
            });
            if (lostMap.size) {
                const groups = Array.from(lostMap.entries()).sort((x, y) => (x[0] < y[0] ? -1 : 1));
                otherDateChangeBusy = true;
                let choice;
                try { choice = await otherAskRemovedDays(groups, days); } finally { otherDateChangeBusy = false; }
                if (!choice) {
                    const f = document.getElementById('globalBookingForm');
                    const fi = f.querySelector('input[name="dateFrom"]'), ti = f.querySelector('input[name="dateTo"]');
                    fi.value = container.dataset.prevFrom || fi.value;
                    ti.value = container.dataset.prevTo || ti.value;
                    otherDateChangeBusy = true;
                    try { fi.dispatchEvent(new Event('change', { bubbles: true })); ti.dispatchEvent(new Event('change', { bubbles: true })); } finally { otherDateChangeBusy = false; }
                    showToast('تم إلغاء تغيير التاريخ');
                    return;
                }
                let moved = 0, deleted = 0;
                const kept = [];
                menus.forEach(m => {
                    if (!m.date || inRange.has(m.date)) { kept.push(m); return; }
                    if (otherMenuIsBlank(m)) return;
                    const target = choice[m.date];
                    if (!target || target === '__delete__') { deleted++; return; }
                    kept.push(Object.assign({}, m, { date: target }));
                    moved++;
                });
                menus = kept;
                otherOpenDay = newOpen;
                renderOtherEventMenus(menus);
                if (moved) showToast(`تم نقل ${moved} منيو لأيام تانية`);
                if (deleted) showToast(`تم مسح ${deleted} منيو`);
            } else {
                otherOpenDay = newOpen;
                renderOtherEventMenus(menus);
            }
            applyOtherEquipDaysLimit(true);
            recalcOtherEquipmentTotal();
        });

        function recalcOtherMenuTotal(menuIdx) {
            const block = document.querySelector(`.other-menu-block[data-menu-idx="${menuIdx}"]`);
            if (!block) return;
            const guestsEl = block.querySelector('.other-menu-guests');
            const priceEl = block.querySelector('.other-menu-price');
            const totalEl = block.querySelector('.other-menu-total');
            if (!totalEl) return;
            const guests = guestsEl ? (parseFloat(guestsEl.value) || 0) : 0;
            const price = priceEl ? (parseFloat(priceEl.value) || 0) : 0;
            totalEl.textContent = otherMenuTotalLabel(guests, price, otherMenuAcFromBlock(block));
            recalcOtherDayTotals();
            recalcOtherPayments();
        }

        function getOtherMenusFromForm() {
            return Array.from(document.querySelectorAll('.other-menu-block')).map(block => {
                const hallSelectEl = block.querySelector('.other-menu-hall');
                const hallId = hallSelectEl ? hallSelectEl.value : '';
                const hall = findHall(hallId);
                const guests = block.querySelector('.other-menu-guests') ? (parseFloat(block.querySelector('.other-menu-guests').value) || 0) : 0;
                const pricePerPerson = block.querySelector('.other-menu-price') ? (parseFloat(block.querySelector('.other-menu-price').value) || 0) : 0;
                const acEl = block.querySelector('.other-menu-ac');
                let ac = [];
                try { ac = acEl && acEl.value ? JSON.parse(acEl.value) : []; } catch (e) { ac = []; }
                const acTotal = otherMenuAcTotal({ alacarte: ac });
                const menuObj = {
                    date:           block.querySelector('.other-menu-date') ? block.querySelector('.other-menu-date').value : '',
                    time:           block.querySelector('.other-menu-time') ? block.querySelector('.other-menu-time').value : '',
                    hallId:         hallId,
                    hallName:       hall ? hall.name : '',
                    setMenuId:      block.querySelector('.other-menu-set') ? block.querySelector('.other-menu-set').value : '',
                    coffeeBreakId:  block.querySelector('.other-menu-coffee') ? block.querySelector('.other-menu-coffee').value : '',
                    _kind:          block.dataset.kind || '',
                    guests:         guests,
                    pricePerPerson: pricePerPerson,
                    total:          guests * pricePerPerson + acTotal,
                    items:          Array.from(block.querySelectorAll('.other-menu-item')).map(inp => inp.value.trim()).filter(v => v),
                    notes:          block.querySelector('.other-menu-block-notes') ? block.querySelector('.other-menu-block-notes').value.trim() : ''
                };
                if (ac.length) menuObj.alacarte = ac;
                return menuObj;
            });
        }

        function addOtherMenuToDay(date) {
            const menus = getOtherMenusFromForm();
            menus.push(otherBlankMenu(date));
            otherOpenDay = date;
            renderOtherEventMenus(menus);
        }
        function addOtherMenuBlock() {
            const days = otherBookingDays();
            addOtherMenuToDay(days.length ? days[days.length - 1] : '');
        }

        function autosizeBookingMenuFields() {
            document.querySelectorAll('#otherEventMenusContainer .other-menu-item, #weddingMenuItemsList .wedding-menu-item').forEach(autosizeMenuItem);
        }

        function onOtherCoffeeBreakChange(menuIdx, cbId) {
            const menus = getOtherMenusFromForm();
            const m = menus[menuIdx];
            if (!m) return;
            const cb = getCoffeeBreaks().find(s => s.id === cbId);
            m.coffeeBreakId = cb ? cb.id : '';
            if (cb) {
                m.setMenuId = '';
                const items = (cb.items || []).map(i => String(i || '').trim()).filter(Boolean);
                m.items = items.length ? items : [''];
                m.pricePerPerson = Number(cb.price) || 0;
                m.notes = cb.notes || '';
                m.total = (Number(m.guests) || 0) * m.pricePerPerson;
            }
            renderOtherEventMenus(menus);
        }

        function onOtherSetMenuChange(menuIdx, setId) {
            const menus = getOtherMenusFromForm();
            const m = menus[menuIdx];
            if (!m) return;
            const set = getSetMenus().find(s => s.id === setId);
            m.setMenuId = set ? set.id : '';
            if (set) m.coffeeBreakId = '';
            if (set) {
                const items = (set.items || []).map(i => String(i || '').trim()).filter(Boolean);
                m.items = items.length ? items : [''];
                m.pricePerPerson = Number(set.price) || 0;
                m.notes = set.notes || '';
                m.total = (Number(m.guests) || 0) * m.pricePerPerson;
            }
            renderOtherEventMenus(menus);
        }

        function removeOtherMenuBlock(idx) {
            const menus = getOtherMenusFromForm();
            if (!menus[idx]) return;
            const inRange = otherBookingDays().indexOf(menus[idx].date) !== -1;
            if (inRange && menus.filter(m => m.date === menus[idx].date).length <= 1) return;
            menus.splice(idx, 1);
            renderOtherEventMenus(menus);
        }

        function addOtherMenuItem(menuIdx) {
            const menus = getOtherMenusFromForm();
            if (!menus[menuIdx]) return;
            menus[menuIdx].items.push('');
            renderOtherEventMenus(menus);
        }

        function removeOtherMenuItem(menuIdx, itemIdx) {
            const menus = getOtherMenusFromForm();
            if (!menus[menuIdx]) return;
            menus[menuIdx].items.splice(itemIdx, 1);
            renderOtherEventMenus(menus);
        }

        // ═══════════════════ تجهيزات المناسبة الخاصة (Data Show / Sound / Flip Chart / Mic) — لكل صنف سعر ═══════════════════
        // hasQty: يظهر حقل "العدد" بجانب الصنف (السعر يُضرب في العدد). غيّرها إلى true لأي صنف يحتاج عدد.
        const OTHER_EQUIPMENT_CATALOG = [
            { key: 'dataShow',    name: 'Data Show Projector',              hasQty: false },
            { key: 'soundSystem', name: 'Sound System (without microphone)', hasQty: false },
            { key: 'flipChart',   name: 'Flip Chart (per unit)',            hasQty: true  },
            { key: 'wirelessMic', name: 'Wireless Microphone',              hasQty: true  }
        ];

        // أيام التجهيزات لا تزيد عن عدد أيام الحجز (من "التاريخ من" إلى "التاريخ إلى")
        function otherMaxEquipDays() { return otherBookingDays().length; }
        function applyOtherEquipDaysLimit(notify) {
            const max = otherMaxEquipDays();
            let clamped = false;
            document.querySelectorAll('#otherEquipmentContainer .other-equip-days, #otherCustomEquipContainer .other-custom-equip-days').forEach(inp => {
                if (max > 0) {
                    inp.max = String(max);
                    if ((parseInt(inp.value, 10) || 0) > max) { inp.value = String(max); clamped = true; }
                } else inp.removeAttribute('max');
            });
            const hint = document.getElementById('otherEquipDaysHint');
            if (hint) hint.textContent = max > 0 ? `(الأيام من 1 إلى ${max} — مدى الحجز)` : '';
            if (clamped && notify) showToast(`أيام التجهيزات لا تزيد عن أيام الحجز (${max})`, 'error');
        }

        function renderOtherEquipment(saved) {
            const container = document.getElementById('otherEquipmentContainer');
            if (!container) return;
            const savedMap = {};
            const savedCustom = [];
            (Array.isArray(saved) ? saved : []).forEach(e => {
                if (!e) return;
                if (e.custom) savedCustom.push(e);
                else if (e.key) savedMap[e.key] = e;
            });
            const customContainer = document.getElementById('otherCustomEquipContainer');
            if (customContainer) customContainer.innerHTML = savedCustom.map(e => otherCustomEquipRowHtml(e.name, e.price, e.qty, e.days)).join('');
            container.innerHTML = OTHER_EQUIPMENT_CATALOG.map(eq => {
                const s = savedMap[eq.key];
                const price = s ? (Number(s.price) || '') : '';
                const qty = s ? (Number(s.qty) || 1) : 1;
                const days = s ? (Number(s.days) || 1) : 1;
                return `
                <div class="other-equip-row bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2" data-equip-key="${eq.key}">
                    <label class="flex items-center gap-2 flex-1 cursor-pointer" style="min-width:190px">
                        <input type="checkbox" class="other-equip-toggle" ${s ? 'checked' : ''} onchange="recalcOtherEquipmentTotal()">
                        <span class="text-sm font-bold text-slate-700" dir="ltr">${escapeHtml(eq.name)}</span>
                    </label>
                    ${eq.hasQty ? `
                    <div class="flex items-center gap-1 text-xs text-slate-400 shrink-0">
                        <span>العدد</span>
                        <input type="number" class="other-equip-qty text-center" style="width:4.5rem" min="1" step="1" value="${qty}" oninput="onOtherEquipInput(this)">
                    </div>` : ''}
                    <div class="flex items-center gap-1 text-xs text-slate-400 shrink-0">
                        <span>الأيام</span>
                        <input type="number" class="other-equip-days text-center" style="width:4rem" min="1" step="1" value="${days}" oninput="onOtherEquipInput(this)">
                    </div>
                    <div class="flex items-center gap-1 text-xs text-slate-400 shrink-0">
                        <input type="number" class="other-equip-price" style="width:7.5rem" min="0" step="any" value="${price}" placeholder="السعر" oninput="onOtherEquipInput(this)">
                        <span>جنيه</span>
                    </div>
                </div>`;
            }).join('');
            recalcOtherEquipmentTotal();
        }

        // تجهيز مخصّص يكتبه المستخدم (اسم + عدد + سعر) — يُحفظ مع الحجز فقط ولا يُضاف للكتالوج الثابت
        function otherCustomEquipRowHtml(name, price, qty, days) {
            const q = Number(qty) || 1;
            const dy = Number(days) || 1;
            const p = (price === '' || price === undefined || price === null) ? '' : (Number(price) || '');
            return `
                <div class="other-custom-equip-row bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2">
                    <input type="text" class="other-custom-equip-name flex-1 text-sm font-bold" style="min-width:170px" dir="auto" value="${escapeHtml(name || '')}" placeholder="اسم التجهيز" oninput="recalcOtherEquipmentTotal()">
                    <div class="flex items-center gap-1 text-xs text-slate-400 shrink-0">
                        <span>العدد</span>
                        <input type="number" class="other-custom-equip-qty text-center" style="width:4.5rem" min="1" step="1" value="${q}" oninput="recalcOtherEquipmentTotal()">
                    </div>
                    <div class="flex items-center gap-1 text-xs text-slate-400 shrink-0">
                        <span>الأيام</span>
                        <input type="number" class="other-custom-equip-days text-center" style="width:4rem" min="1" step="1" value="${dy}" oninput="recalcOtherEquipmentTotal()">
                    </div>
                    <div class="flex items-center gap-1 text-xs text-slate-400 shrink-0">
                        <input type="number" class="other-custom-equip-price" style="width:7.5rem" min="0" step="any" value="${p}" placeholder="السعر" oninput="recalcOtherEquipmentTotal()">
                        <span>جنيه</span>
                    </div>
                    <button type="button" onclick="removeOtherCustomEquipRow(this)" class="p-1.5 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg shrink-0" title="حذف التجهيز">
                        <i data-lucide="trash-2" class="w-4 h-4"></i>
                    </button>
                </div>`;
        }

        function addOtherCustomEquipRow() {
            const container = document.getElementById('otherCustomEquipContainer');
            if (!container) return;
            container.insertAdjacentHTML('beforeend', otherCustomEquipRowHtml('', '', 1, 1));
            if (typeof lucide !== "undefined") refreshIcons('otherCustomEquipContainer');
            applyOtherEquipDaysLimit(false);
            const inputs = container.querySelectorAll('.other-custom-equip-name');
            inputs.forEach(autosizeMenuItem);
            if (inputs.length) inputs[inputs.length - 1].focus();
        }

        function removeOtherCustomEquipRow(btn) {
            const row = btn.closest('.other-custom-equip-row');
            if (row) row.remove();
            recalcOtherEquipmentTotal();
        }

        // كتابة سعر أكبر من صفر تفعّل الصنف تلقائيًا (حتى لا يُنسى تفعيله وبالتالي لا يُحفظ)
        function onOtherEquipInput(el) {
            const row = el.closest('.other-equip-row');
            if (row && (el.classList.contains('other-equip-price') || el.classList.contains('other-equip-days')) && (parseFloat(el.value) || 0) > 0) {
                const cb = row.querySelector('.other-equip-toggle');
                if (cb) cb.checked = true;
            }
            recalcOtherEquipmentTotal();
        }

        function getOtherEquipmentFromForm() {
            const result = [];
            document.querySelectorAll('.other-equip-row').forEach(row => {
                const cb = row.querySelector('.other-equip-toggle');
                if (!cb || !cb.checked) return;
                const key = row.dataset.equipKey;
                const eq = OTHER_EQUIPMENT_CATALOG.find(x => x.key === key);
                if (!eq) return;
                const price = parseFloat(row.querySelector('.other-equip-price').value) || 0;
                const qtyEl = row.querySelector('.other-equip-qty');
                const qty = qtyEl ? Math.max(1, parseInt(qtyEl.value, 10) || 1) : 1;
                const daysEl = row.querySelector('.other-equip-days');
                const days = daysEl ? Math.min(otherMaxEquipDays() || Infinity, Math.max(1, parseInt(daysEl.value, 10) || 1)) : 1;
                result.push({ key: eq.key, name: eq.name, price: price, qty: qty, days: days, total: price * qty * days });
            });
            document.querySelectorAll('.other-custom-equip-row').forEach((row, i) => {
                const name = row.querySelector('.other-custom-equip-name').value.trim();
                if (!name) return;
                const price = parseFloat(row.querySelector('.other-custom-equip-price').value) || 0;
                const qty = Math.max(1, parseInt(row.querySelector('.other-custom-equip-qty').value, 10) || 1);
                const cDaysEl = row.querySelector('.other-custom-equip-days');
                const days = cDaysEl ? Math.min(otherMaxEquipDays() || Infinity, Math.max(1, parseInt(cDaysEl.value, 10) || 1)) : 1;
                result.push({ key: 'custom_' + i, name: name, price: price, qty: qty, days: days, total: price * qty * days, custom: true });
            });
            return result;
        }

        function recalcOtherEquipmentTotal() {
            const box = document.getElementById('otherEquipmentTotal');
            if (!box) return;
            applyOtherEquipDaysLimit(true);
            recalcOtherPayments();
            const list = getOtherEquipmentFromForm();
            if (!list.length) { box.classList.add('hidden'); box.textContent = ''; return; }
            box.classList.remove('hidden');
            box.textContent = 'إجمالي التجهيزات: ' + fmtEGP(list.reduce((sum, e) => sum + e.total, 0));
        }

        // ═══════════════════ مقدمات الحجز للمناسبة الخاصة (أدمن فقط) — تُخصم من الإجمالي ويظهر المتبقي ═══════════════════

        function otherPaymentRowHtml(val) {
            const v = (val === '' || val === undefined || val === null) ? '' : (Number(val) || '');
            return `
                <div class="other-payment-row flex items-center gap-2">
                    <input type="number" class="other-payment-input flex-1" min="0" step="any" value="${v}" placeholder="مبلغ المقدم" oninput="recalcOtherPayments()">
                    <span class="text-xs text-slate-400 shrink-0">جنيه</span>
                    <button type="button" onclick="removeOtherPaymentRow(this)" class="p-1.5 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg shrink-0" title="حذف المقدم">
                        <i data-lucide="trash-2" class="w-4 h-4"></i>
                    </button>
                </div>`;
        }

        function renderOtherPayments(payments) {
            const container = document.getElementById('otherPaymentsContainer');
            if (!container) return;
            const list = Array.isArray(payments) ? payments.filter(n => Number(n) > 0) : [];
            container.innerHTML = list.map(n => otherPaymentRowHtml(n)).join('');
            if (typeof lucide !== "undefined") refreshIcons('otherPaymentsContainer');
            recalcOtherPayments();
        }

        function addOtherPaymentRow() {
            const container = document.getElementById('otherPaymentsContainer');
            if (!container) return;
            container.insertAdjacentHTML('beforeend', otherPaymentRowHtml(''));
            if (typeof lucide !== "undefined") refreshIcons('otherPaymentsContainer');
            const inputs = container.querySelectorAll('.other-payment-input');
            if (inputs.length) inputs[inputs.length - 1].focus();
            recalcOtherPayments();
        }

        function removeOtherPaymentRow(btn) {
            const row = btn.closest('.other-payment-row');
            if (row) row.remove();
            recalcOtherPayments();
        }

        function getOtherPaymentsFromForm() {
            return Array.from(document.querySelectorAll('.other-payment-input'))
                .map(inp => parseFloat(inp.value) || 0)
                .filter(n => n > 0);
        }

        // شريط الإجمالي الثابت أسفل الفورم (موبايل فقط): يظهر لنوع "مناسبة خاصة أخرى" فقط ويتحدث لحظيًا
        function updateOtherStickyTotal(total, paid) {
            const bar = document.getElementById('otherStickyTotalBar');
            if (!bar) return;
            const typeEl = document.getElementById('globalEventType');
            const isOther = !!typeEl && (typeEl.value === 'other' || typeEl.value === 'wedding');
            bar.classList.toggle('hidden', !isOther);
            const val = document.getElementById('otherStickyTotalVal');
            if (val && isOther) val.textContent = Math.round(Number(total) || 0).toLocaleString('en-US');
            // المتبقي يظهر فقط لو فيه مقدم مسجّل (وإلا يساوي الإجمالي ويزحم الشريط)
            const paidNum = Number(paid) || 0;
            const showRemain = isOther && paidNum > 0;
            const remWrap = document.getElementById('otherStickyRemainWrap');
            const remVal = document.getElementById('otherStickyRemainVal');
            const totWrap = document.getElementById('otherStickyTotalWrap');
            const unit = document.getElementById('otherStickyTotalUnit');
            if (remWrap) remWrap.classList.toggle('hidden', !showRemain);
            if (totWrap) { totWrap.classList.toggle('flex-1', !showRemain); totWrap.classList.toggle('justify-between', !showRemain); }
            if (unit) unit.classList.toggle('hidden', showRemain);
            if (remVal && showRemain) {
                const rem = Math.round((Number(total) || 0) - paidNum);
                remVal.textContent = rem.toLocaleString('en-US');
                remVal.style.color = rem > 0 ? '#fca5a5' : '#86efac';
            }
        }
        function syncOtherStickyBar() {
            const typeEl = document.getElementById('globalEventType');
            if (typeEl && typeEl.value === 'other') recalcOtherPayments();
            else if (typeEl && typeEl.value === 'wedding') recalcWeddingTotals();
            else { const bar = document.getElementById('otherStickyTotalBar'); if (bar) bar.classList.add('hidden'); }
        }

        function recalcOtherPayments() {
            const section = document.getElementById('otherPaymentsSection');
            const box = document.getElementById('otherPaymentsTotalsBox');
            const totBox = document.getElementById('otherEventTotalsBox');
            // كارت المقدمات ظاهر لجميع المستخدمين
            if (section) section.classList.remove('hidden');
            const menusList = getOtherMenusFromForm();
            const menusTotal = menusList.reduce((sum, m) => sum + (Number(m.total) || 0), 0);
            const equipTotal = getOtherEquipmentFromForm().reduce((sum, e) => sum + (Number(e.total) || 0), 0);
            const total = menusTotal + equipTotal;
            const paid = getOtherPaymentsFromForm().reduce((s, n) => s + n, 0);
            const remaining = total - paid;
            updateOtherStickyTotal(total, paid);
            const fDays = otherEventTotals({ menus: menusList, equipment: [] }).days;
            const dayLines = fDays.length > 1 ? fDays.map(d => `<div class="flex justify-between text-slate-500 text-xs"><span>• يوم ${otherDayLabel(d.date)}</span><span class="font-bold">${fmtEGP(d.total)}</span></div>`).join('') : '';
            if (totBox) totBox.innerHTML = `
                <div class="flex justify-between text-slate-600"><span>إجمالي المنيو</span><span class="font-bold">${fmtEGP(menusTotal)}</span></div>
                ${dayLines}
                <div class="flex justify-between text-slate-600"><span>إجمالي التجهيزات</span><span class="font-bold">${fmtEGP(equipTotal)}</span></div>
                <div class="flex justify-between text-base text-[#6E1418] font-black pt-2 border-t border-amber-200"><span>إجمالي المناسبة</span><span>${fmtEGP(total)}</span></div>
            `;
            if (box) box.innerHTML = `
                <div class="flex justify-between text-slate-600"><span>إجمالي المناسبة</span><span class="font-bold">${fmtEGP(total)}</span></div>
                <div class="flex justify-between text-emerald-700 font-bold"><span>مقدمات الحجز</span><span>${fmtEGP(paid)}</span></div>
                <div class="flex justify-between font-black ${remaining > 0 ? 'text-red-600' : 'text-emerald-700'}"><span>المتبقي</span><span>${fmtEGP(remaining)}</span></div>
            `;
        }

        function collectOtherMenuDataFromForm() {
            return { menus: getOtherMenusFromForm().filter(m => !otherMenuIsBlank(m)).map(m => { const c = Object.assign({}, m); delete c._kind; return c; }), equipment: getOtherEquipmentFromForm(), payments: getOtherPaymentsFromForm() };
        }

        function fillOtherMenuFormFromBooking(om) {
            otherOpenDay = null;
            renderOtherEventMenus(om && om.menus && om.menus.length ? om.menus : null);
            renderOtherEquipment(om && om.equipment ? om.equipment : null);
            renderOtherPayments(om && om.payments ? om.payments : null);
            requestAnimationFrame(autosizeBookingMenuFields);
        }

        function populateWeddingPackageSelect() {
            const select = document.getElementById('weddingPackageSelect');
            if (!select) return;
            const current = select.value;
            select.innerHTML = state.weddingSettings.packages.map(p =>
                `<option value="${p.id}">${p.name} (افتراضي ${fmtEGP(p.price)}/فرد)</option>`
            ).join('');
            if (current && state.weddingSettings.packages.some(p => p.id === current)) select.value = current;
        }

        function onWeddingPackageChange() {
            const pkgId = document.getElementById('weddingPackageSelect').value;
            const pkg = state.weddingSettings.packages.find(p => p.id === pkgId);
            if (pkg) document.getElementById('weddingPricePerPerson').value = pkg.price;
            renderWeddingPackageMenuPreview(pkg ? (pkg.menuItems || []) : [], pkg ? (pkg.menuNotes || '') : '');
            recalcWeddingTotals();
        }

        function renderWeddingPackageMenuPreview(items, notes) {
            const box = document.getElementById('weddingPackageMenuPreview');
            if (!box) return;
            box.classList.remove('hidden');
            const list = document.getElementById('weddingMenuItemsList');
            list.innerHTML = (items && items.length ? items : ['']).map((item, i) => `
                <div class="flex items-start gap-2">
                    <textarea rows="1" class="wedding-menu-item flex-1 text-sm" data-idx="${i}" oninput="autosizeMenuItem(this)" onkeydown="if(event.key==='Enter')event.preventDefault()" placeholder="اسم الصنف">${escapeHtml(item || '')}</textarea>
                    <button type="button" onclick="removeWeddingMenuItem(${i})" class="p-1.5 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg shrink-0" title="حذف الصنف">
                        <i data-lucide="x" class="w-4 h-4"></i>
                    </button>
                </div>
            `).join('');
            document.getElementById('weddingMenuNotes').value = notes || '';
            if (typeof lucide !== "undefined") refreshIcons('weddingPackageMenuPreview');
            autosizeBookingMenuFields();
        }

        function getWeddingMenuItemsFromForm() {
            return Array.from(document.querySelectorAll('.wedding-menu-item')).map(inp => inp.value.trim()).filter(v => v);
        }

        function getWeddingMenuNotesFromForm() {
            const ta = document.getElementById('weddingMenuNotes');
            return ta ? ta.value.trim() : '';
        }

        function addWeddingMenuItem() {
            const items = getWeddingMenuItemsFromForm();
            items.push('');
            renderWeddingPackageMenuPreview(items, getWeddingMenuNotesFromForm());
            document.querySelectorAll('.wedding-menu-item')[items.length - 1]?.focus();
        }

        function removeWeddingMenuItem(idx) {
            const items = Array.from(document.querySelectorAll('.wedding-menu-item')).map(inp => inp.value);
            items.splice(idx, 1);
            renderWeddingPackageMenuPreview(items, getWeddingMenuNotesFromForm());
        }

        // بناء صف إضافة واحد (يُستخدم لعناصر الكتالوج الثابتة ولعناصر مخصّصة يضيفها المستخدم لهذا الحجز فقط)
        function weddingExtraRowHtml(key, name, value, perGuest, checked) {
            const safeName = (name || '').replace(/"/g, '&quot;');
            return `
                <div class="extra-row bg-slate-50 border border-slate-200 rounded-xl p-3" data-extra-row="${key}">
                    <div class="flex items-center gap-2 mb-2">
                        <input type="checkbox" class="wedding-extra-toggle" data-extra="${key}" ${checked ? 'checked' : ''} onchange="recalcWeddingTotals()">
                        <input type="text" class="wedding-extra-name flex-1 text-sm font-bold text-slate-700 bg-transparent border-0 outline-none rounded px-1 focus:bg-white focus:ring-2 focus:ring-amber-100" data-extra="${key}" value="${safeName}" placeholder="اسم الإضافة" oninput="recalcWeddingTotals()">
                        <button type="button" onclick="removeWeddingExtraRow('${key}')" class="text-slate-400 hover:text-red-600 transition-colors shrink-0 p-1" title="حذف هذه الإضافة">
                            <i data-lucide="trash-2" class="w-4 h-4"></i>
                        </button>
                    </div>
                    <div class="flex items-center gap-2">
                        <input type="number" class="wedding-extra-value" data-extra="${key}" value="${value || ''}" min="0" step="any" oninput="recalcWeddingTotals()">
                        ${key === 'chair' ? '<span class="text-xs text-slate-400 shrink-0">× فرد</span>' : ''}
                    </div>
                </div>
            `;
        }

        // customExtras: عناصر خاصة بهذا الحجز فقط (أُضيفت يدويًا ولا توجد في كتالوج الإعدادات العام)
        function renderWeddingExtrasInputs(customExtras) {
            const container = document.getElementById('weddingExtrasContainer');
            if (!container) return;
            const catalogHtml = state.weddingSettings.extras.map(ex =>
                weddingExtraRowHtml(ex.key, ex.name, ex.value, ex.perGuest, false)
            ).join('');
            const customHtml = (customExtras || []).map(ex =>
                weddingExtraRowHtml(ex.key, ex.name, ex.value, ex.perGuest, !!ex.active)
            ).join('');
            container.innerHTML = catalogHtml + customHtml;
            applyWeddingFieldPermissions();
            if (typeof lucide !== 'undefined') refreshIcons('weddingExtrasContainer');
        }

        // إضافة عنصر إضافة جديد مخصّص لهذا الحجز فقط (بدون التأثير على كتالوج الإعدادات العام)
        function addWeddingExtraRow() {
            const container = document.getElementById('weddingExtrasContainer');
            if (!container) return;
            const key = 'custom_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
            container.insertAdjacentHTML('beforeend', weddingExtraRowHtml(key, '', 0, false, true));
            applyWeddingFieldPermissions();
            if (typeof lucide !== 'undefined') refreshIcons('weddingExtrasContainer');
            const nameInput = container.querySelector(`.wedding-extra-name[data-extra="${key}"]`);
            if (nameInput) nameInput.focus();
            recalcWeddingTotals();
        }

        // حذف عنصر إضافة من هذا الحجز فقط (لا يمس كتالوج الإعدادات العام)
        function removeWeddingExtraRow(key) {
            const row = document.querySelector(`.extra-row[data-extra-row="${key}"]`);
            if (row) row.remove();
            recalcWeddingTotals();
        }

        function renderWeddingPaymentsInputs() {
            const container = document.getElementById('weddingPaymentsContainer');
            if (!container) return;
            container.innerHTML = [1,2,3,4,5,6].map(n =>
                `<input type="number" class="wedding-payment-input" placeholder="دفعة ${n}" min="0" step="any" oninput="recalcWeddingTotals()">`
            ).join('');
        }

        // يقفل حقول الأسعار والخصومات على غير الأدمن (اختيار الباقة وعدد الأفراد والدفعات يبقى متاح للجميع)
        function applyWeddingFieldPermissions() {
            const isAdmin = state.currentUserEmail === ADMIN_EMAIL;
            const priceInput = document.getElementById('weddingPricePerPerson');
            if (priceInput) priceInput.disabled = !isAdmin;
            // تفاصيل الإضافات (العنوان + زر الإضافة + الصفوف) تظهر للأدمن فقط؛ المستخدم العادي تتفعّل عنده الإضافات تلقائيًا
            const _exBox = document.getElementById('weddingExtrasContainer');
            if (_exBox) {
                _exBox.classList.toggle('hidden', !isAdmin);
                const _exHead = _exBox.previousElementSibling;
                if (_exHead) _exHead.classList.toggle('hidden', !isAdmin);
            }
            document.querySelectorAll('.wedding-extra-value').forEach(el => el.disabled = !isAdmin);
            document.querySelectorAll('.wedding-extra-perguest').forEach(el => el.disabled = !isAdmin);
        }

        function getWeddingExtrasBreakdown() {
            const guests = parseFloat(document.getElementById('weddingGuests').value) || 0;
            let extrasTotal = 0, chairTotal = 0;
            const extras = [];
            document.querySelectorAll('.wedding-extra-toggle').forEach(cb => {
                const key = cb.dataset.extra;
                const nameInput = document.querySelector(`.wedding-extra-name[data-extra="${key}"]`);
                const valInput = document.querySelector(`.wedding-extra-value[data-extra="${key}"]`);
                const def = state.weddingSettings.extras.find(e => e.key === key);
                const name = (nameInput ? nameInput.value.trim() : '') || (def ? def.name : key);
                const perGuest = (key === 'chair'); // الكرسي فقط يُضرب تلقائيًا في عدد الأفراد
                const value = parseFloat(valInput.value) || 0;
                const active = cb.checked;
                let lineTotal = 0;
                if (active) {
                    lineTotal = perGuest ? value * guests : value;
                    if (perGuest) chairTotal += lineTotal; else extrasTotal += lineTotal;
                }
                extras.push({ key, name, perGuest, value, active, lineTotal });
            });
            return { guests, extras, extrasTotal, chairTotal };
        }

        function recalcWeddingTotals() {
            const box = document.getElementById('weddingTotalsBox');
            if (!box) return;
            const price = parseFloat(document.getElementById('weddingPricePerPerson').value) || 0;
            const { guests, extrasTotal, chairTotal } = getWeddingExtrasBreakdown();
            const subtotal = price * guests;
            const total = subtotal + extrasTotal + chairTotal;

            let paid = 0;
            document.querySelectorAll('.wedding-payment-input').forEach(inp => { paid += parseFloat(inp.value) || 0; });
            const remaining = total - paid;
            updateOtherStickyTotal(total, paid);

            box.innerHTML = `
                <div class="flex justify-between text-slate-600"><span>إجمالي الأفراد (${guests} × ${fmtEGP(price)})</span><span class="font-bold">${fmtEGP(subtotal)}</span></div>
                ${state.currentUserEmail === ADMIN_EMAIL ? `<div class="flex justify-between text-slate-600"><span>الإضافات</span><span class="font-bold">${fmtEGP(extrasTotal + chairTotal)}</span></div>` : ''}
                <div class="flex justify-between text-base text-[#6E1418] font-black pt-2 border-t border-amber-200"><span>الإجمالي</span><span>${fmtEGP(total)}</span></div>
                <div class="flex justify-between text-emerald-700 font-bold"><span>المدفوع</span><span>${fmtEGP(paid)}</span></div>
                <div class="flex justify-between font-black ${remaining > 0 ? 'text-red-600' : 'text-emerald-700'}"><span>المتبقي</span><span>${fmtEGP(remaining)}</span></div>
            `;
        }

        function collectWeddingDataFromForm() {
            const pkgId = document.getElementById('weddingPackageSelect').value;
            const pkg = state.weddingSettings.packages.find(p => p.id === pkgId);
            const price = parseFloat(document.getElementById('weddingPricePerPerson').value) || 0;
            const { guests, extras, extrasTotal, chairTotal } = getWeddingExtrasBreakdown();
            const subtotal = price * guests;
            const total = subtotal + extrasTotal + chairTotal;
            const payments = Array.from(document.querySelectorAll('.wedding-payment-input')).map(inp => parseFloat(inp.value) || 0);
            const paidTotal = payments.reduce((s, n) => s + n, 0);

            return {
                packageId: pkgId,
                packageName: pkg ? pkg.name : (pkgId || '-'),
                pricePerPerson: price,
                guests,
                subtotal,
                extras,
                extrasTotal,
                chairTotal,
                total,
                payments,
                paidTotal,
                remaining: total - paidTotal,
                menuItems: getWeddingMenuItemsFromForm(),
                menuNotes: getWeddingMenuNotesFromForm(),
                calculatedAt: new Date().toISOString()
            };
        }

        function fillWeddingFormFromBooking(w) {
            // حجز فرح موجود = إضافاته كما حددها الأدمن (لا تُفعّل تلقائيًا)؛ حجز جديد = التفعيل التلقائي للمستخدم العادي
            const _wSec = document.getElementById('weddingCalcSection');
            if (_wSec) _wSec.dataset.autoApplied = w ? '1' : '';
            if (!document.getElementById('weddingPackageSelect').options.length) populateWeddingPackageSelect();
            // عناصر هذا الحجز التي لا توجد في كتالوج الإعدادات العام (أُضيفت يدويًا لهذا الحجز فقط) — لازم تُعرض كصفوف إضافية
            const catalogKeys = new Set(state.weddingSettings.extras.map(ex => ex.key));
            const customExtras = (w && w.extras) ? w.extras.filter(ex => !catalogKeys.has(ex.key)) : [];
            renderWeddingExtrasInputs(customExtras);
            renderWeddingPaymentsInputs();
            applyWeddingFieldPermissions();
            if (!w) {
                // حجز جديد: اختار أول باقة وحمّل سعرها ومنيو الباقة (بعد form.reset() السعر بيتفضّى)
                const _sel = document.getElementById('weddingPackageSelect');
                if (_sel && _sel.options.length && !_sel.value) _sel.selectedIndex = 0;
                onWeddingPackageChange();
                return;
            }

            document.getElementById('weddingPackageSelect').value = w.packageId || '';
            document.getElementById('weddingGuests').value = w.guests || '';
            document.getElementById('weddingPricePerPerson').value = w.pricePerPerson || '';
            const pkgForMenu = state.weddingSettings.packages.find(p => p.id === (w.packageId || ''));
            const menuItems = (w.menuItems && w.menuItems.length) ? w.menuItems : (pkgForMenu ? pkgForMenu.menuItems : []);
            const menuNotes = (w.menuNotes !== undefined && w.menuNotes !== '') ? w.menuNotes : (pkgForMenu ? pkgForMenu.menuNotes : '');
            renderWeddingPackageMenuPreview(menuItems, menuNotes);

            (w.extras || []).forEach(ex => {
                const cb = document.querySelector(`.wedding-extra-toggle[data-extra="${ex.key}"]`);
                const valInput = document.querySelector(`.wedding-extra-value[data-extra="${ex.key}"]`);
                const nameInput = document.querySelector(`.wedding-extra-name[data-extra="${ex.key}"]`);
                if (cb) cb.checked = !!ex.active;
                if (valInput) valInput.value = ex.value;
                if (nameInput && ex.name) nameInput.value = ex.name;
            });

            const paymentInputs = document.querySelectorAll('.wedding-payment-input');
            (w.payments || []).forEach((val, i) => { if (paymentInputs[i]) paymentInputs[i].value = val || ''; });

            recalcWeddingTotals();
        }

        // نص/صفوف تفاصيل باقة الفرح لإدراجها في: مودال التفاصيل، الطباعة، البريد، والمشاركة
        // opts.excludePrices = true لإخفاء صفوف الإجمالي/المدفوع/المتبقي (يُستخدم في البريد لأن ملف PDF بالأسعار يُرفق يدويًا)
        function weddingSummaryRows(b, opts) {
            if (!b || b.eventType !== 'wedding' || !b.wedding) return [];
            const excludePrices = !!(opts && opts.excludePrices);
            const hideRoomsExtra = !!(opts && opts.hideRoomsExtra);
            const w = b.wedding;
            const activeExtras = (w.extras || []).filter(ex => ex.active && !(hideRoomsExtra && ex.key === 'rooms'));
            const extrasLine = activeExtras.length
                ? activeExtras.map(ex => ex.name).join(' + ')
                : 'لا يوجد';
            const pkg = state.weddingSettings.packages.find(p => p.id === w.packageId);
            const menuItems = (w.menuItems && w.menuItems.filter(m => m.trim()).length) ? w.menuItems.filter(m => m.trim()) : (pkg && pkg.menuItems ? pkg.menuItems.filter(m => m.trim()) : []);
            const menuNotes = (w.menuNotes && w.menuNotes.trim()) ? w.menuNotes.trim() : (pkg && pkg.menuNotes ? pkg.menuNotes.trim() : '');
            const rows = [
                ['نوع الحجز', 'فرح / خطوبة — باقة ' + (w.packageName || '-')],
            ];
            if (menuItems.length) rows.push(['المنيو', menuItems.join('، ')]);
            if (menuNotes) rows.push(['ملاحظات المنيو', menuNotes]);
            const guestsCount = w.guests || 0;
            const pricePerPerson = w.pricePerPerson || 0;
            const menuTotal = (w.subtotal !== undefined && w.subtotal !== null) ? w.subtotal : (guestsCount * pricePerPerson);
            const guestsValue = (pricePerPerson && !excludePrices)
                ? `${guestsCount} فرد × ${fmtEGP(pricePerPerson)} = ${fmtEGP(menuTotal)} (إجمالي المنيو)`
                : `${guestsCount} فرد`;
            rows.push(['عدد الأفراد', guestsValue]);
            // تفاصيل الإضافات للأدمن فقط
            if (state.currentUserEmail === ADMIN_EMAIL) rows.push(['الإضافات', extrasLine]);
            if (!excludePrices) {
                rows.push(
                    ['إجمالي الحجز', fmtEGP(w.total)],
                    ['المدفوع', fmtEGP(w.paidTotal)],
                    ['المتبقي', fmtEGP(w.remaining)],
                );
            }
            return rows;
        }
        function weddingSummaryLines(b, opts) {
            return weddingSummaryRows(b, opts).map(r => `${r[0]}: ${r[1]}`);
        }

        // ═══════════════════ حاسبة باقة فرح سريعة (بدون حفظ كحجز) ═══════════════════

        function toggleQuickCalcModal() {
            if (isGuest()) return;
            const modal = document.getElementById('quickCalcModal');
            if (modal.classList.contains('hidden')) {
                renderQuickCalcModal();
                modal.classList.remove('hidden');
            } else {
                modal.classList.add('hidden');
            }
        }

        function renderQuickCalcModal() {
            const isAdmin = state.currentUserEmail === ADMIN_EMAIL;
            const body = document.getElementById('quickCalcBody');
            body.innerHTML = `
                <div class="input-group bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                    <label class="required">الباقة</label>
                    <select id="qcPackageSelect" onchange="onQcPackageChange()">
                        ${state.weddingSettings.packages.map(p => `<option value="${p.id}">${p.name} (${fmtEGP(p.price)}/فرد)</option>`).join('')}
                    </select>
                </div>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <div class="input-group bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                        <label class="required">عدد الأفراد</label>
                        <input type="number" id="qcGuests" min="0" step="1" placeholder="" oninput="recalcQuickCalc()">
                    </div>
                    <div class="input-group bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                        <label>سعر الفرد (جنيه)</label>
                        <input type="number" id="qcPricePerPerson" min="0" step="any" ${isAdmin ? '' : 'disabled'} oninput="recalcQuickCalc()">
                    </div>
                </div>
                ${!isAdmin ? `
                <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-2.5" id="qcExtrasContainer">
                    <div class="qc-emp-line">دي جي</div>
                    <div class="qc-emp-line">الاستديو: 2 كاميرا HD مع ميكسر وكاميرا كرين وبروجيكتور</div>
                    <div class="qc-emp-line">الديكور: كوشة ومدخل للقاعة ودانس فلور وليزر وكراسي فيرفورجيه</div>
                    <div class="flex justify-between items-center pt-2.5 border-t border-slate-200 text-sm font-black text-slate-700"><span>إجمالي الإضافات</span><span id="qcEmpExtrasTotal"></span></div>
                </div>
                <div id="qcMenuCard"></div>
                ` : `
                <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-2.5" id="qcExtrasContainer">
                    ${state.weddingSettings.extras.map(ex => `
                        <div class="bg-slate-50 border border-slate-200 rounded-xl p-3">
                            <label class="flex items-center gap-2 text-sm font-bold text-slate-700 mb-2 cursor-pointer">
                                <input type="checkbox" class="qc-extra-toggle" data-extra="${ex.key}" checked onchange="recalcQuickCalc()">
                                ${ex.name} ${ex.perGuest ? '<span class="text-[10px] text-slate-400 font-normal">(× عدد الأفراد)</span>' : ''}
                            </label>
                            <div class="flex items-center gap-2">
                                <input type="number" class="qc-extra-value" data-extra="${ex.key}" value="${ex.value || ''}" min="0" step="any" ${isAdmin ? '' : 'disabled'} oninput="recalcQuickCalc()">
                                <span class="text-xs text-slate-400 shrink-0">${ex.perGuest ? 'جنيه/فرد' : 'جنيه'}</span>
                            </div>
                        </div>
                    `).join('')}
                </div>
                `}
                <div id="qcTotalsBox" class="bg-amber-50/60 rounded-xl p-4 space-y-1.5 text-sm border border-amber-100"></div>
                ${isAdmin ? `<button type="button" onclick="convertQuickCalcToBooking()" class="w-full bg-gradient-to-r from-[#6E1418] to-[#8a1c22] hover:from-[#5a1013] hover:to-[#6E1418] text-white font-black py-4 rounded-2xl shadow-xl shadow-[#6E1418]/30 transition-all duration-300 transform active:scale-[0.98] flex items-center justify-center gap-3 text-lg">
                    <i data-lucide="calendar-plus" class="w-6 h-6 text-[#A88A45]"></i>
                    <span>تحويل إلى حجز جديد</span>
                </button>` : ''}
            `;
            onQcPackageChange();
            if (typeof lucide !== "undefined") refreshIcons('quickCalcModal');
        }

        function onQcPackageChange() {
            const pkg = state.weddingSettings.packages.find(p => p.id === document.getElementById('qcPackageSelect').value);
            if (pkg) document.getElementById('qcPricePerPerson').value = pkg.price;
            const menuCard = document.getElementById('qcMenuCard');
            if (menuCard) {
                const items = pkg ? (pkg.menuItems || []).filter(m => (m || '').trim()) : [];
                const notes = pkg ? (pkg.menuNotes || '').trim() : '';
                menuCard.innerHTML = (items.length || notes) ? `
                    <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                        <div class="text-sm font-black text-slate-700 mb-2.5">أصناف الوجبة${pkg ? ' — ' + escapeHtml(pkg.name) : ''}</div>
                        ${items.length ? `<div class="flex flex-wrap gap-1.5">${items.map(item => `<span class="text-xs font-bold bg-[#A88A45]/10 text-[#8f753a] px-2.5 py-1 rounded-lg border border-[#A88A45]/20" style="max-width:100%;white-space:normal;overflow-wrap:anywhere;line-height:1.6">${escapeHtml(item)}</span>`).join('')}</div>` : ''}
                        ${notes ? `<p class="text-xs text-slate-500 font-medium bg-amber-50 rounded-lg px-2.5 py-1.5 border border-amber-100 mt-2">${escapeHtml(notes)}</p>` : ''}
                    </div>` : '';
            }
            recalcQuickCalc();
        }

        function recalcQuickCalc() {
            const guests = parseFloat(document.getElementById('qcGuests').value) || 0;
            const price = parseFloat(document.getElementById('qcPricePerPerson').value) || 0;
            let extrasTotal = 0, chairTotal = 0;
            if (state.currentUserEmail !== ADMIN_EMAIL) {
                const exv = k => parseFloat((state.weddingSettings.extras.find(e => e.key === k) || {}).value) || 0;
                const empExtras = exv('dj') + exv('video') + exv('decor') + exv('rooms') + exv('chair') * guests;
                const subtotalE = price * guests;
                document.getElementById('qcEmpExtrasTotal').textContent = fmtEGP(empExtras);
                document.getElementById('qcTotalsBox').innerHTML = `
                    <div class="flex justify-between text-slate-600"><span>إجمالي الأفراد</span><span class="font-bold">${fmtEGP(subtotalE)}</span></div>
                    <div class="flex justify-between text-slate-600"><span>إجمالي الإضافات</span><span class="font-bold">${fmtEGP(empExtras)}</span></div>
                    <div class="flex justify-between text-base text-[#6E1418] font-black pt-2 border-t border-amber-200"><span>الإجمالي</span><span>${fmtEGP(subtotalE + empExtras)}</span></div>
                `;
                return;
            }
            document.querySelectorAll('.qc-extra-toggle').forEach(cb => {
                if (!cb.checked) return;
                const key = cb.dataset.extra;
                const def = state.weddingSettings.extras.find(e => e.key === key) || {};
                const val = parseFloat(document.querySelector(`.qc-extra-value[data-extra="${key}"]`).value) || 0;
                if (def.perGuest) chairTotal += val * guests; else extrasTotal += val;
            });
            const subtotal = price * guests;
            const total = subtotal + extrasTotal + chairTotal;
            document.getElementById('qcTotalsBox').innerHTML = `
                <div class="flex justify-between text-slate-600"><span>إجمالي الأفراد</span><span class="font-bold">${fmtEGP(subtotal)}</span></div>
                <div class="flex justify-between text-slate-600"><span>الإضافات</span><span class="font-bold">${fmtEGP(extrasTotal)}</span></div>
                <div class="flex justify-between text-slate-600"><span>كرسي الديكور</span><span class="font-bold">${fmtEGP(chairTotal)}</span></div>
                <div class="flex justify-between text-base text-[#6E1418] font-black pt-2 border-t border-amber-200"><span>الإجمالي</span><span>${fmtEGP(total)}</span></div>
            `;
        }

        // ينقل بيانات الحاسبة السريعة إلى فورم حجز جديد (نوع فرح/خطوبة) ليكمل الموظف باقي بيانات الحجز
        function convertQuickCalcToBooking() {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            const pkgId = document.getElementById('qcPackageSelect').value;
            const guests = document.getElementById('qcGuests').value;
            const price = document.getElementById('qcPricePerPerson').value;
            const extraStates = Array.from(document.querySelectorAll('.qc-extra-toggle')).map(cb => ({
                key: cb.dataset.extra,
                active: cb.checked,
                value: parseFloat(document.querySelector(`.qc-extra-value[data-extra="${cb.dataset.extra}"]`).value) || 0
            }));

            document.getElementById('quickCalcModal').classList.add('hidden');
            toggleGlobalBookingModal(); // يفتح فورم حجز جديد بالحالة الافتراضية

            document.getElementById('globalEventType').value = 'wedding';
            onEventTypeChange();

            document.getElementById('weddingPackageSelect').value = pkgId;
            document.getElementById('weddingGuests').value = guests;
            document.getElementById('weddingPricePerPerson').value = price;
            extraStates.forEach(st => {
                const cb = document.querySelector(`.wedding-extra-toggle[data-extra="${st.key}"]`);
                const valInput = document.querySelector(`.wedding-extra-value[data-extra="${st.key}"]`);
                if (cb) cb.checked = st.active;
                if (valInput) valInput.value = st.value;
            });
            recalcWeddingTotals();
            showToast('تم نقل بيانات الحاسبة — أكمل بيانات القاعة والعميل والتاريخ', 'success');
        }

        // ═══════════════════ إدارة القاعات (أدمن فقط) ═══════════════════

        let _hallsDraft = [];
        let _hallsDirty = false;

        function ensureHallsModal() {
            let m = document.getElementById('hallsManageModal');
            if (m) return m;
            m = document.createElement('div');
            m.id = 'hallsManageModal';
            m.className = 'hidden fixed inset-0 z-[70] flex items-center justify-center p-4 modal-backdrop animate-fade-in';
            m.innerHTML = `
                <div class="bg-white rounded-3xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
                    <div class="flex items-center justify-between p-5 border-b border-slate-100">
                        <h3 class="text-lg font-black text-[#6E1418] flex items-center gap-2"><i data-lucide="building-2" class="w-5 h-5"></i> إدارة القاعات</h3>
                        <button onclick="toggleHallsManageModal()" class="p-2 text-slate-400 hover:text-slate-700 rounded-xl"><i data-lucide="x" class="w-5 h-5"></i></button>
                    </div>
                    <div id="hallsManageBody" class="p-5 overflow-y-auto space-y-3"></div>
                    <div class="p-4 border-t border-slate-100 flex gap-2">
                        <button onclick="addHallDraft()" class="flex-1 py-2.5 rounded-xl border border-dashed border-slate-300 text-slate-600 font-bold text-sm hover:bg-slate-50">+ إضافة قاعة</button>
                        <button onclick="saveHallsFromModal()" class="flex-1 py-2.5 rounded-xl bg-[#6E1418] text-white font-black text-sm hover:opacity-90">حفظ</button>
                    </div>
                </div>`;
            document.body.appendChild(m);
            return m;
        }

        function toggleHallsManageModal() {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            const m = ensureHallsModal();
            if (m.classList.contains('hidden')) {
                _hallsDraft = HALLS.map(h => ({ id: h.id, name: h.name, icon: h.icon, colorKey: h.colorKey, customColor: h.customColor || '' }));
                _hallsDirty = false;
                renderHallsManageBody();
                m.classList.remove('hidden');
            } else {
                m.classList.add('hidden');
            }
        }

        // اختيار لون القاعة: دايرة قوس قزح بتفتح منتقي الألوان الكامل
        function _hallCurrentHex(h) {
            return normHex(h.customColor) || (HALL_COLOR_PRESETS[h.colorKey] || HALL_COLOR_PRESETS.blue).dot.toLowerCase();
        }
        function setHallColor(i, hex, rerender) {
            const h = _hallsDraft[i]; if (!h) return;
            h.customColor = normHex(hex);
            _hallsDirty = true;
            const dot = document.getElementById('hallColorDot' + i);
            if (dot) dot.style.background = _hallCurrentHex(h);
            if (rerender) renderHallsManageBody();
        }
        function renderHallsManageBody() {
            const body = document.getElementById('hallsManageBody');
            if (!body) return;
            body.innerHTML = _hallsDraft.map((h, i) => {
                const cur = _hallCurrentHex(h);
                return `
                <div class="flex items-center gap-2 p-3 rounded-2xl border border-slate-200 bg-slate-50">
                    <span id="hallColorDot${i}" class="w-3 h-8 rounded-full shrink-0" style="background:${cur}"></span>
                    <input type="text" value="${escapeHtml(h.name)}" placeholder="اسم القاعة" oninput="_hallsDraft[${i}].name = this.value; _hallsDirty = true"
                        class="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm font-bold">
                    <label class="relative w-8 h-8 rounded-full shrink-0 overflow-hidden cursor-pointer border-2 border-white shadow-sm" title="اختيار لون القاعة"
                        style="background:conic-gradient(red,yellow,lime,aqua,blue,magenta,red)">
                        <input type="color" value="${cur}" class="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
                            oninput="setHallColor(${i}, this.value, false)" onchange="setHallColor(${i}, this.value, false)">
                    </label>
                    <button onclick="removeHallDraft(${i})" class="p-2 text-red-500 hover:bg-red-50 rounded-xl shrink-0" title="حذف"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
                </div>`;
            }).join('');
            if (window.lucide) lucide.createIcons();
        }

        function addHallDraft() {
            const used = new Set(_hallsDraft.map(h => h.colorKey));
            const keys = Object.keys(HALL_COLOR_PRESETS);
            const colorKey = keys.find(k => !used.has(k)) || 'blue';
            _hallsDraft.push({ id: 'hall_' + Date.now().toString(36), name: '', icon: 'building-2', colorKey });
            _hallsDirty = true;
            renderHallsManageBody();
        }

        function removeHallDraft(i) {
            const h = _hallsDraft[i];
            if (!h) return;
            if (_hallsDraft.length <= 1) { showToast('لا يمكن حذف آخر قاعة', 'error'); return; }
            const used = state.bookings.filter(b => b && b.hallId === h.id && !b.deleted).length;
            if (used > 0) { showToast(`لا يمكن حذف "${h.name}" — لديها ${used} حجز. يمكنك تغيير اسمها بدلاً من ذلك`, 'error'); return; }
            if (!confirm(`حذف القاعة "${h.name || 'بدون اسم'}"؟`)) return;
            _hallsDraft.splice(i, 1);
            _hallsDirty = true;
            renderHallsManageBody();
        }

        async function saveHallsFromModal() {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            const clean = _hallsDraft.map(h => { const o = { id: h.id, name: (h.name || '').trim(), icon: h.icon || 'building-2', colorKey: h.colorKey }; const cc = normHex(h.customColor); if (cc) o.customColor = cc; return o; });
            if (!clean.length) { showToast('يجب وجود قاعة واحدة على الأقل', 'error'); return; }
            if (clean.some(h => !h.name)) { showToast('اكتب اسماً لكل قاعة', 'error'); return; }
            try {
                if (CLOUD_ENABLED) await db.ref('hallsSettings').set(clean);
                applyHalls(clean);
                _hallsDirty = false;
                document.getElementById('hallsManageModal').classList.add('hidden');
                render();
                showToast('تم حفظ القاعات', 'success');
            } catch (e) {
                console.error(e);
                showToast('تعذر الحفظ — تحقق من الصلاحيات والاتصال', 'error');
            }
        }

        // ═══════════════════ إعدادات باقات الأفراح (أدمن فقط) ═══════════════════

        function toggleWeddingSettingsModal() {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            const modal = document.getElementById('weddingSettingsModal');
            if (modal.classList.contains('hidden')) {
                renderWeddingSettingsModal();
                modal.classList.remove('hidden');
                autosizeAllWeddingFields();
                requestAnimationFrame(autosizeAllWeddingFields);
                setTimeout(autosizeAllWeddingFields, 150);
            } else {
                modal.classList.add('hidden');
            }
        }

        function renderWeddingSettingsModal() {
            const body = document.getElementById('weddingSettingsBody');
            body.innerHTML = `
                <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                    <div class="font-bold text-[#6E1418] mb-3">أسعار الباقات (جنيه/فرد)</div>
                    <div class="space-y-2.5">
                        ${state.weddingSettings.packages.map((p, i) => `
                            <div class="flex items-center gap-3">
                                <span class="ws-package-name text-sm font-bold text-slate-600">${p.name}</span>
                                <input type="number" class="ws-package-price w-32" data-idx="${i}" value="${p.price || ''}" min="0" step="any">
                            </div>
                        `).join('')}
                    </div>
                </div>

                <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                    <div class="font-bold text-[#6E1418] mb-3 flex items-center gap-2">
                        <i data-lucide="utensils" class="w-4 h-4"></i> منيو الباقات
                    </div>
                    <div class="space-y-4">
                        ${state.weddingSettings.packages.map((p, i) => `
                            <div class="border border-slate-200 rounded-2xl overflow-hidden">
                                <button type="button" onclick="toggleMenuSection(${i})"
                                    class="w-full flex items-center justify-between px-4 py-3 bg-slate-50 hover:bg-slate-100 transition-colors">
                                    <span class="font-bold text-sm text-slate-700 flex items-center gap-2">
                                        <i data-lucide="chef-hat" class="w-4 h-4 text-[#A88A45]"></i>
                                        باقة ${p.name}
                                        <span class="text-[10px] font-normal text-slate-400">(${(p.menuItems||[]).length} صنف)</span>
                                    </span>
                                    <i data-lucide="chevron-down" class="w-4 h-4 text-slate-400 menu-chevron-${i} transition-transform"></i>
                                </button>
                                <div id="menuSection_${i}" class="hidden p-4 space-y-3 bg-white">
                                    <div id="menuItems_${i}" class="space-y-2">
                                        ${(p.menuItems||[]).map((item, j) => `
                                            <div class="flex items-start gap-2 menu-item-row">
                                                <textarea rows="1" class="ws-menu-item flex-1 text-sm" data-pkg="${i}" data-item="${j}"
                                                    oninput="autosizeMenuItem(this)" onkeydown="if(event.key==='Enter')event.preventDefault()"
                                                    placeholder="مثال: شوربة فراخ">${escapeHtml(item)}</textarea>
                                                <button type="button" onclick="removeMenuItem(${i},${j})"
                                                    class="shrink-0 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors">
                                                    <i data-lucide="x" class="w-3.5 h-3.5"></i>
                                                </button>
                                            </div>
                                        `).join('')}
                                    </div>
                                    <button type="button" onclick="addMenuItem(${i})"
                                        class="inline-flex items-center gap-1.5 text-xs font-bold text-[#6E1418] hover:text-white hover:bg-[#6E1418] bg-[#6E1418]/5 px-3 py-1.5 rounded-lg transition-colors border border-[#6E1418]/10">
                                        <i data-lucide="plus" class="w-3.5 h-3.5"></i> إضافة صنف
                                    </button>
                                    <div>
                                        <label class="text-xs font-bold text-slate-500 mb-1 block">ملاحظات المنيو</label>
                                        <textarea class="ws-menu-notes w-full text-sm rounded-xl border border-slate-200 p-2.5 resize-none bg-slate-50 outline-none focus:border-[#A88A45] focus:bg-white" 
                                            data-pkg="${i}" rows="2" placeholder="أي تفاصيل إضافية عن المنيو...">${escapeHtml(p.menuNotes||'')}</textarea>
                                    </div>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>

                <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                    <div class="font-bold text-[#6E1418] mb-3">الإضافات</div>
                    <div class="space-y-2.5">
                        ${state.weddingSettings.extras.map((ex, i) => `
                            <div class="ws-extra-card">
                                <textarea rows="1" class="ws-extra-name text-sm font-bold text-slate-700" data-idx="${i}"
                                    oninput="autosizeMenuItem(this)" onkeydown="if(event.key==='Enter')event.preventDefault()"
                                    placeholder="اسم الإضافة">${escapeHtml(String(ex.name || ''))}</textarea>
                                <div class="ws-extra-price-row">
                                    <span class="ws-extra-price-label">السعر${ex.perGuest ? ' (جنيه/فرد)' : ' (جنيه)'}</span>
                                    <input type="number" class="ws-extra-value" data-idx="${i}" value="${ex.value || ''}" min="0" step="any">
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>
                <button type="button" onclick="commitWeddingSettingsFromForm()" class="w-full bg-gradient-to-r from-[#6E1418] to-[#8a1c22] text-white font-black py-3.5 rounded-2xl shadow-lg flex items-center justify-center gap-2">
                    <i data-lucide="check-circle" class="w-5 h-5 text-[#A88A45]"></i> حفظ الإعدادات
                </button>
            `;
            if (typeof lucide !== "undefined") refreshIcons('weddingSettingsModal');
            autosizeAllWeddingFields();
            requestAnimationFrame(autosizeAllWeddingFields);
        }

        function autosizeMenuItem(el) {
            if (!el) return;
            el.style.height = 'auto';
            if (el.scrollHeight) {
                const border = el.offsetHeight - el.clientHeight; // الحدود لا تدخل في scrollHeight
                el.style.height = (el.scrollHeight + border) + 'px';
            }
        }

        function autosizeAllWeddingFields() {
            document.querySelectorAll('#weddingSettingsBody .ws-extra-name, #weddingSettingsBody .ws-menu-item').forEach(autosizeMenuItem);
        }

        function toggleMenuSection(pkgIdx) {
            const section = document.getElementById('menuSection_' + pkgIdx);
            const chevron = document.querySelector('.menu-chevron-' + pkgIdx);
            if (!section) return;
            const isHidden = section.classList.contains('hidden');
            section.classList.toggle('hidden', !isHidden);
            if (isHidden) section.querySelectorAll('.ws-menu-item').forEach(autosizeMenuItem);
            if (chevron) chevron.style.transform = isHidden ? 'rotate(180deg)' : '';
        }

        function addMenuItem(pkgIdx) {
            // حفظ القيم الحالية أولاً قبل إعادة الرسم
            _collectMenuFromForm();
            const p = state.weddingSettings.packages[pkgIdx];
            if (!p.menuItems) p.menuItems = [];
            p.menuItems.push('');
            renderWeddingSettingsModal();
            // إعادة فتح القسم
            const section = document.getElementById('menuSection_' + pkgIdx);
            const chevron = document.querySelector('.menu-chevron-' + pkgIdx);
            if (section) { section.classList.remove('hidden'); if (chevron) chevron.style.transform = 'rotate(180deg)'; }
            // التركيز على آخر حقل
            const inputs = document.querySelectorAll(`.ws-menu-item[data-pkg="${pkgIdx}"]`);
            if (inputs.length) inputs[inputs.length - 1].focus();
        }

        function removeMenuItem(pkgIdx, itemIdx) {
            _collectMenuFromForm();
            const p = state.weddingSettings.packages[pkgIdx];
            if (!p.menuItems) return;
            p.menuItems.splice(itemIdx, 1);
            renderWeddingSettingsModal();
            const section = document.getElementById('menuSection_' + pkgIdx);
            const chevron = document.querySelector('.menu-chevron-' + pkgIdx);
            if (section) { section.classList.remove('hidden'); if (chevron) chevron.style.transform = 'rotate(180deg)'; }
        }

        function _collectMenuFromForm() {
            document.querySelectorAll('.ws-menu-item').forEach(inp => {
                const pi = Number(inp.dataset.pkg), ii = Number(inp.dataset.item);
                if (state.weddingSettings.packages[pi]) {
                    if (!state.weddingSettings.packages[pi].menuItems) state.weddingSettings.packages[pi].menuItems = [];
                    state.weddingSettings.packages[pi].menuItems[ii] = inp.value;
                }
            });
            document.querySelectorAll('.ws-menu-notes').forEach(ta => {
                const pi = Number(ta.dataset.pkg);
                if (state.weddingSettings.packages[pi]) state.weddingSettings.packages[pi].menuNotes = ta.value;
            });
        }

        function commitWeddingSettingsFromForm() {
            document.querySelectorAll('.ws-package-price').forEach(inp => {
                state.weddingSettings.packages[Number(inp.dataset.idx)].price = parseFloat(inp.value) || 0;
            });
            document.querySelectorAll('.ws-extra-value').forEach(inp => {
                state.weddingSettings.extras[Number(inp.dataset.idx)].value = parseFloat(inp.value) || 0;
            });
            document.querySelectorAll('.ws-extra-name').forEach(inp => {
                const nm = inp.value.trim();
                if (nm) state.weddingSettings.extras[Number(inp.dataset.idx)].name = nm;
            });
            _collectMenuFromForm();
            saveWeddingSettingsToCloud();
        }

        // ═══════════════════ عرض محتويات Set Menus وباقات الأفراح (قراءة فقط — لجميع المستخدمين) ═══════════════════
        let _menuViewerKind = '';
        function toggleMenuViewer(kind) {
            const modal = document.getElementById('menuViewerModal');
            if (!modal) return;
            const isOpen = !modal.classList.contains('hidden');
            if (isOpen && _menuViewerKind === kind) { modal.classList.add('hidden'); return; }
            _menuViewerKind = kind;
            renderMenuViewer(kind);
            modal.classList.remove('hidden');
            const b = document.getElementById('menuViewerBody');
            if (b) b.scrollTop = 0;
        }
        function mvToggleCard(el) {
            const card = el.closest('.mv-card');
            if (card) card.classList.toggle('open');
        }
        function mvToggleAll() {
            const cards = document.querySelectorAll('#menuViewerBody .mv-card');
            const anyClosed = Array.from(cards).some(c => !c.classList.contains('open'));
            cards.forEach(c => c.classList.toggle('open', anyClosed));
            const btn = document.getElementById('mvToggleAllBtn');
            if (btn) btn.textContent = anyClosed ? 'طي الكل' : 'فتح الكل';
        }
        function _mvCardHtml(name, price, items, notes) {
            const list = (items || []).map(x => String(x).trim()).filter(Boolean);
            return `<div class="mv-card">
                <button type="button" class="mv-head" onclick="mvToggleCard(this)">
                    <span class="mv-name">${escapeHtml(name)}<span class="mv-count">${list.length} صنف</span></span>
                    <span class="mv-price">${price ? fmtEGP(price) + ' <small>/فرد</small>' : ''}</span>
                    <i data-lucide="chevron-down" class="w-4 h-4 mv-chev"></i>
                </button>
                <div class="mv-body">
                    ${list.length ? '<ul class="mv-list">' + list.map(x => `<li>${escapeHtml(x)}</li>`).join('') + '</ul>' : '<div class="mv-empty">لا توجد أصناف</div>'}
                    ${notes && String(notes).trim() ? `<div class="mv-notes">${escapeHtml(String(notes).trim())}</div>` : ''}
                </div>
            </div>`;
        }
        function renderMenuViewer(kind) {
            const body = document.getElementById('menuViewerBody');
            const title = document.getElementById('menuViewerTitle');
            const sub = document.getElementById('menuViewerSub');
            if (!body) return;
            if (kind === 'greenhouse' || kind === 'beverage') { renderAlacarteViewer(kind, body, title, sub); return; }
            let html = '';
            if (kind === 'wedding') {
                if (title) title.textContent = 'باقات الأفراح';
                if (sub) sub.textContent = 'محتويات كل باقة وسعر الفرد';
                const pk = (state.weddingSettings && state.weddingSettings.packages) || [];
                html = pk.map(p => _mvCardHtml('باقة ' + p.name, p.price, p.menuItems, p.menuNotes)).join('');
                if (!pk.length) html = '<div class="mv-empty">لا توجد باقات</div>';
            } else {
                if (title) title.textContent = 'Set Menus';
                if (sub) sub.textContent = 'منيوهات المناسبات والمؤتمرات وسعر الفرد';
                const sets = getSetMenus();
                const cbs = getCoffeeBreaks();
                html = sets.map(s => _mvCardHtml(s.name, s.price, s.items, s.notes)).join('');
                if (cbs.length) html += '<div class="mv-section">Coffee Breaks</div>' + cbs.map(s => _mvCardHtml(s.name, s.price, s.items, s.notes)).join('');
                if (!sets.length && !cbs.length) html = '<div class="mv-empty">لا توجد منيوهات جاهزة بعد</div>';
            }
            body.innerHTML = `<button type="button" id="mvToggleAllBtn" class="mv-all" onclick="mvToggleAll()">فتح الكل</button>${html}`;
            if (typeof lucide !== "undefined") refreshIcons('menuViewerModal');
        }

        // عرض منيو الألاكارت — قراءة فقط لجميع المستخدمين
        function renderAlacarteViewer(kind, body, title, sub) {
            const bev = kind === 'beverage';
            if (title) title.textContent = bev ? 'المشروبات' : 'الألاكارت';
            if (sub) sub.textContent = bev ? 'قائمة المشروبات وأسعارها' : 'منيو الألاكارت — الأسعار شاملة 12% خدمة و14% ضريبة';
            body.innerHTML = '<div class="mv-empty">جاري تحميل المنيو...</div>';
            (bev ? loadBeverageMenu() : loadGreenhouseMenu()).then(sections => {
                if (_menuViewerKind !== kind) return;
                const cards = sections.map(sec => {
                    const items = sec.items || [];
                    // أقسام بسعرين (زي الأنبذة: زجاجة / كأس)
                    const cols = sec.columns || [];
                    const priceHtml = it => (it.price2 !== undefined && it.price2 !== null)
                        ? [it.price, it.price2].map((p, i) => `<div>${cols[i] ? `<small>${escapeHtml(cols[i].ar || cols[i].en)}</small> ` : ''}${fmtEGP(p)}</div>`).join('')
                        : fmtEGP(it.price);
                    const rows = items.map(it => {
                        const q = [it.ar, it.en, it.descAr, it.descEn].join(' ').toLowerCase();
                        return `<div class="mv-ac-row" data-q="${escapeHtml(q)}">
                            <div class="mv-ac-main">
                                <div class="mv-ac-ar">${escapeHtml(it.ar || it.en)}</div>
                                <div class="mv-ac-en" dir="ltr">${escapeHtml(String(it.en || '').trim())}</div>
                                ${it.descAr ? `<div class="mv-ac-desc">${ghDescHtml(it.descAr)}</div>` : ''}
                            </div>
                            <div class="mv-ac-price">${priceHtml(it)}</div>
                        </div>`;
                    }).join('');
                    return `<div class="mv-card mv-ac-sec">
                        <button type="button" class="mv-head" onclick="mvToggleCard(this)">
                            <span class="mv-name">${escapeHtml(sec.ar || '')} · ${escapeHtml(sec.en || '')}<span class="mv-count">${items.length} صنف</span></span>
                            <i data-lucide="chevron-down" class="w-4 h-4 mv-chev"></i>
                        </button>
                        <div class="mv-body">${rows}</div>
                    </div>`;
                }).join('');
                body.innerHTML = `<div style="display:flex;gap:6px;align-items:center;margin-bottom:8px">
                        <input type="search" id="ghViewSearch" placeholder="بحث في المنيو..." class="mv-ac-search">
                        <button type="button" id="mvToggleAllBtn" class="mv-all" style="margin:0;white-space:nowrap" onclick="mvToggleAll()">فتح الكل</button>
                    </div>${cards}<div id="ghViewNone" class="mv-empty hidden">لا توجد نتائج</div>`;
                const si = document.getElementById('ghViewSearch');
                if (si) si.addEventListener('input', () => {
                    const q = si.value.trim().toLowerCase();
                    let any = false;
                    body.querySelectorAll('.mv-ac-sec').forEach(card => {
                        let n = 0;
                        card.querySelectorAll('.mv-ac-row').forEach(r => { const hit = !q || r.dataset.q.indexOf(q) !== -1; r.classList.toggle('hidden', !hit); if (hit) n++; });
                        card.classList.toggle('hidden', n === 0);
                        if (q && n) card.classList.add('open');
                        if (n) any = true;
                    });
                    const none = document.getElementById('ghViewNone');
                    if (none) none.classList.toggle('hidden', any);
                });
                if (typeof lucide !== 'undefined') refreshIcons('menuViewerModal');
            }).catch(() => {
                if (_menuViewerKind !== kind) return;
                body.innerHTML = `<div class="mv-empty">تعذّر تحميل ${bev ? 'قائمة المشروبات' : 'الألاكارت'} — تأكد من الاتصال بالإنترنت وإن ملف ${bev ? 'beverage-menu-data.js' : 'greenhouse_data.js'} بجانب Restaevents.html</div>`;
            });
        }

        // ═══════════════════ إعدادات Set Menus (أدمن فقط) ═══════════════════
        // كل Set فيه: اسم تلقائي (Set menu #N) + سعر الفرد + أصناف + ملاحظات. الحجز بياخد نسخة من الأصناف والسعر وقت الاختيار،
        // فتعديل الـ Set بعد كده ما بيغيّرش الحجوزات القديمة (زي باقات الأفراح).
        let _setMenuOpenIds = [];

        function toggleSetMenusModal() {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            const modal = document.getElementById('setMenusModal');
            if (modal.classList.contains('hidden')) {
                renderSetMenusModal();
                modal.classList.remove('hidden');
                autosizeAllSetMenuFields();
                requestAnimationFrame(autosizeAllSetMenuFields);
            } else {
                modal.classList.add('hidden');
            }
        }

        function autosizeAllSetMenuFields() {
            document.querySelectorAll('#setMenusBody .sm-item').forEach(autosizeMenuItem);
        }

        function renderSetMenusModal() {
            const body = document.getElementById('setMenusBody');
            if (!body) return;
            const sets = getSetMenus();
            const cards = sets.map((s, i) => {
                const open = _setMenuOpenIds.includes(s.id);
                const items = (s.items && s.items.length) ? s.items : [];
                return `
                <div class="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-sm" data-set-card="${i}">
                    <div class="flex items-center gap-2 px-3 py-2.5 bg-slate-50 border-b border-slate-100">
                        <button type="button" onclick="toggleSetMenuCard(${i})" class="flex-1 min-w-0 flex items-center justify-between gap-2 text-right hover:opacity-80 transition-opacity">
                            <span class="font-bold text-sm text-slate-700 flex items-center gap-2 flex-wrap">
                                <i data-lucide="chef-hat" class="w-4 h-4 text-[#A88A45]"></i>
                                ${escapeHtml(s.name)}
                                <span class="text-[10px] font-normal text-slate-400">(${items.filter(x => String(x).trim()).length} صنف)</span>
                            </span>
                            <i data-lucide="chevron-down" class="w-4 h-4 text-slate-400 sm-chevron-${i} transition-transform shrink-0" style="${open ? 'transform:rotate(180deg)' : ''}"></i>
                        </button>
                        <div class="flex items-center gap-1.5 shrink-0">
                            <input type="number" class="sm-price" style="width:6.5rem" data-set="${i}" value="${s.price || ''}" min="0" step="any" placeholder="سعر الفرد">
                            <span class="text-[10px] font-bold text-slate-500">جنيه/فرد</span>
                        </div>
                    </div>
                    <div id="setMenuBody_${i}" class="${open ? '' : 'hidden'} p-4 space-y-3 bg-white">
                        <div class="space-y-2">
                            ${items.map((item, j) => `
                                <div class="flex items-start gap-2">
                                    <textarea rows="1" class="sm-item flex-1 text-sm" data-set="${i}" data-item="${j}"
                                        oninput="autosizeMenuItem(this)" onkeydown="if(event.key==='Enter')event.preventDefault()"
                                        placeholder="اسم الصنف">${escapeHtml(item)}</textarea>
                                    <button type="button" onclick="removeSetMenuItem(${i},${j})" class="shrink-0 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors" title="حذف الصنف">
                                        <i data-lucide="x" class="w-3.5 h-3.5"></i>
                                    </button>
                                </div>`).join('')}
                        </div>
                        <button type="button" onclick="addSetMenuItem(${i})" class="inline-flex items-center gap-1.5 text-xs font-bold text-[#6E1418] hover:text-white hover:bg-[#6E1418] bg-[#6E1418]/5 px-3 py-1.5 rounded-lg transition-colors border border-[#6E1418]/10">
                            <i data-lucide="plus" class="w-3.5 h-3.5"></i> إضافة صنف
                        </button>
                        <div>
                            <label class="text-xs font-bold text-slate-500 mb-1 block">ملاحظات المنيو</label>
                            <textarea class="sm-notes w-full text-sm rounded-xl border border-slate-200 p-2.5 resize-none bg-slate-50 outline-none focus:border-[#A88A45] focus:bg-white" data-set="${i}" rows="2" placeholder="أي تفاصيل إضافية عن المنيو...">${escapeHtml(s.notes || '')}</textarea>
                        </div>
                        <button type="button" onclick="removeSetMenu(${i})" class="inline-flex items-center gap-1.5 text-xs font-bold text-red-500 hover:text-white hover:bg-red-500 bg-red-50 px-3 py-1.5 rounded-lg transition-colors border border-red-100">
                            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i> حذف ${escapeHtml(s.name)}
                        </button>
                    </div>
                </div>`;
            }).join('');
            body.innerHTML = `
                ${sets.length ? '' : '<div class="text-center text-sm text-slate-400 font-bold py-6 bg-white rounded-2xl border border-dashed border-slate-200">لسه مفيش Set Menus — اضغط "إضافة Set Menu" تحت.</div>'}
                <div class="space-y-3">${cards}</div>
                <button type="button" onclick="addSetMenu()" class="w-full inline-flex items-center justify-center gap-1.5 text-sm font-bold text-[#6E1418] hover:text-white hover:bg-[#6E1418] bg-[#6E1418]/5 px-3 py-2.5 rounded-xl transition-colors border border-[#6E1418]/10">
                    <i data-lucide="plus" class="w-4 h-4"></i> إضافة Set Menu
                </button>
                <button type="button" onclick="commitSetMenusFromForm()" class="w-full bg-gradient-to-r from-[#6E1418] to-[#8a1c22] text-white font-black py-3.5 rounded-2xl shadow-lg flex items-center justify-center gap-2">
                    <i data-lucide="check-circle" class="w-5 h-5 text-[#A88A45]"></i> حفظ الإعدادات
                </button>`;
            if (typeof lucide !== "undefined") refreshIcons('setMenusModal');
            autosizeAllSetMenuFields();
        }

        function toggleSetMenuCard(i) {
            const s = getSetMenus()[i];
            const sec = document.getElementById('setMenuBody_' + i);
            const chev = document.querySelector('.sm-chevron-' + i);
            if (!s || !sec) return;
            const opening = sec.classList.contains('hidden');
            sec.classList.toggle('hidden', !opening);
            if (chev) chev.style.transform = opening ? 'rotate(180deg)' : '';
            _setMenuOpenIds = opening ? _setMenuOpenIds.concat(s.id) : _setMenuOpenIds.filter(id => id !== s.id);
            if (opening) sec.querySelectorAll('.sm-item').forEach(autosizeMenuItem);
        }

        // يقرأ القيم الحالية من الفورم داخل state (من غير حفظ في السحابة)
        function _collectSetMenusFromForm() {
            const sets = getSetMenus();
            sets.forEach((s, i) => {
                if (!document.getElementById('setMenuBody_' + i)) return;
                const price = document.querySelector(`.sm-price[data-set="${i}"]`);
                if (price) s.price = parseFloat(price.value) || 0;
                s.items = Array.from(document.querySelectorAll(`.sm-item[data-set="${i}"]`)).map(t => t.value);
                const notes = document.querySelector(`.sm-notes[data-set="${i}"]`);
                if (notes) s.notes = notes.value;
            });
        }

        function _renumberSetMenus() {
            getSetMenus().forEach((s, i) => { s.name = 'Set menu #' + (i + 1); });
        }

        function addSetMenu() {
            _collectSetMenusFromForm();
            if (!Array.isArray(state.weddingSettings.setMenus)) state.weddingSettings.setMenus = [];
            const id = 'set_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
            state.weddingSettings.setMenus.push({ id, name: '', price: 0, items: [''], notes: '' });
            _renumberSetMenus();
            _setMenuOpenIds.push(id);
            renderSetMenusModal();
            const body = document.getElementById('setMenusBody');
            if (body) body.scrollTop = body.scrollHeight;
        }

        function removeSetMenu(i) {
            const s = getSetMenus()[i];
            if (!s) return;
            if (!confirm('حذف ' + s.name + '؟ (الحجوزات القديمة اللي استخدمته مش هتتأثر)')) return;
            _collectSetMenusFromForm();
            state.weddingSettings.setMenus.splice(i, 1);
            _renumberSetMenus();
            renderSetMenusModal();
        }

        function addSetMenuItem(i) {
            _collectSetMenusFromForm();
            const s = getSetMenus()[i];
            if (!s) return;
            s.items = s.items || [];
            s.items.push('');
            if (!_setMenuOpenIds.includes(s.id)) _setMenuOpenIds.push(s.id);
            renderSetMenusModal();
            const inputs = document.querySelectorAll(`.sm-item[data-set="${i}"]`);
            if (inputs.length) inputs[inputs.length - 1].focus();
        }

        function removeSetMenuItem(i, j) {
            _collectSetMenusFromForm();
            const s = getSetMenus()[i];
            if (!s || !s.items) return;
            s.items.splice(j, 1);
            if (!_setMenuOpenIds.includes(s.id)) _setMenuOpenIds.push(s.id);
            renderSetMenusModal();
        }

        async function commitSetMenusFromForm() {
            if (state.currentUserEmail !== ADMIN_EMAIL) {
                showToast('عذراً، تعديل Set Menus متاح للأدمن فقط.', 'error');
                return;
            }
            _collectSetMenusFromForm();
            getSetMenus().forEach(s => { s.items = (s.items || []).map(x => String(x || '').trim()).filter(Boolean); });
            _renumberSetMenus();
            try {
                if (CLOUD_ENABLED) await db.ref('weddingSettings').set(state.weddingSettings);
                localStorage.setItem('hotel_wedding_settings', JSON.stringify(state.weddingSettings));
                showToast('✅ تم حفظ إعدادات Set Menus بنجاح', 'success');
                renderSetMenusModal();
                document.querySelectorAll('.other-menu-set').forEach(sel => { const cur = sel.value; sel.innerHTML = setMenuOptionsHtml(cur); sel.value = cur; });
            } catch (err) {
                showToast('حدث خطأ أثناء حفظ Set Menus: ' + err.message, 'error');
            }
        }

        // ═══════════════════ إعدادات Coffee Breaks (أدمن فقط) ═══════════════════
        // كل Set فيه: اسم تلقائي (Coffee break #N) + سعر الفرد + أصناف + ملاحظات. الحجز بياخد نسخة من الأصناف والسعر وقت الاختيار،
        // فتعديل الـ Set بعد كده ما بيغيّرش الحجوزات القديمة (زي باقات الأفراح).
        let _coffeeBreakOpenIds = [];

        function toggleCoffeeBreaksModal() {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            const modal = document.getElementById('coffeeBreaksModal');
            if (modal.classList.contains('hidden')) {
                renderCoffeeBreaksModal();
                modal.classList.remove('hidden');
                autosizeAllCoffeeBreakFields();
                requestAnimationFrame(autosizeAllCoffeeBreakFields);
            } else {
                modal.classList.add('hidden');
            }
        }

        function autosizeAllCoffeeBreakFields() {
            document.querySelectorAll('#coffeeBreaksBody .cbk-item').forEach(autosizeMenuItem);
        }

        function renderCoffeeBreaksModal() {
            const body = document.getElementById('coffeeBreaksBody');
            if (!body) return;
            const sets = getCoffeeBreaks();
            const cards = sets.map((s, i) => {
                const open = _coffeeBreakOpenIds.includes(s.id);
                const items = (s.items && s.items.length) ? s.items : [];
                return `
                <div class="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-sm" data-set-card="${i}">
                    <div class="flex items-center gap-2 px-3 py-2.5 bg-slate-50 border-b border-slate-100">
                        <button type="button" onclick="toggleCoffeeBreakCard(${i})" class="flex-1 min-w-0 flex items-center justify-between gap-2 text-right hover:opacity-80 transition-opacity">
                            <span class="font-bold text-sm text-slate-700 flex items-center gap-2 flex-wrap">
                                <i data-lucide="coffee" class="w-4 h-4 text-[#A88A45]"></i>
                                ${escapeHtml(s.name)}
                                <span class="text-[10px] font-normal text-slate-400">(${items.filter(x => String(x).trim()).length} صنف)</span>
                            </span>
                            <i data-lucide="chevron-down" class="w-4 h-4 text-slate-400 cbk-chevron-${i} transition-transform shrink-0" style="${open ? 'transform:rotate(180deg)' : ''}"></i>
                        </button>
                        <div class="flex items-center gap-1.5 shrink-0">
                            <input type="number" class="cbk-price" style="width:6.5rem" data-set="${i}" value="${s.price || ''}" min="0" step="any" placeholder="سعر الفرد">
                            <span class="text-[10px] font-bold text-slate-500">جنيه/فرد</span>
                        </div>
                    </div>
                    <div id="coffeeBreakBody_${i}" class="${open ? '' : 'hidden'} p-4 space-y-3 bg-white">
                        <div class="space-y-2">
                            ${items.map((item, j) => `
                                <div class="flex items-start gap-2">
                                    <textarea rows="1" class="cbk-item flex-1 text-sm" data-set="${i}" data-item="${j}"
                                        oninput="autosizeMenuItem(this)" onkeydown="if(event.key==='Enter')event.preventDefault()"
                                        placeholder="اسم الصنف">${escapeHtml(item)}</textarea>
                                    <button type="button" onclick="removeCoffeeBreakItem(${i},${j})" class="shrink-0 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors" title="حذف الصنف">
                                        <i data-lucide="x" class="w-3.5 h-3.5"></i>
                                    </button>
                                </div>`).join('')}
                        </div>
                        <button type="button" onclick="addCoffeeBreakItem(${i})" class="inline-flex items-center gap-1.5 text-xs font-bold text-[#6E1418] hover:text-white hover:bg-[#6E1418] bg-[#6E1418]/5 px-3 py-1.5 rounded-lg transition-colors border border-[#6E1418]/10">
                            <i data-lucide="plus" class="w-3.5 h-3.5"></i> إضافة صنف
                        </button>
                        <div>
                            <label class="text-xs font-bold text-slate-500 mb-1 block">ملاحظات المنيو</label>
                            <textarea class="cbk-notes w-full text-sm rounded-xl border border-slate-200 p-2.5 resize-none bg-slate-50 outline-none focus:border-[#A88A45] focus:bg-white" data-set="${i}" rows="2" placeholder="أي تفاصيل إضافية عن المنيو...">${escapeHtml(s.notes || '')}</textarea>
                        </div>
                        <button type="button" onclick="removeCoffeeBreak(${i})" class="inline-flex items-center gap-1.5 text-xs font-bold text-red-500 hover:text-white hover:bg-red-500 bg-red-50 px-3 py-1.5 rounded-lg transition-colors border border-red-100">
                            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i> حذف ${escapeHtml(s.name)}
                        </button>
                    </div>
                </div>`;
            }).join('');
            body.innerHTML = `
                ${sets.length ? '' : '<div class="text-center text-sm text-slate-400 font-bold py-6 bg-white rounded-2xl border border-dashed border-slate-200">لسه مفيش Coffee Breaks — اضغط "إضافة Coffee Break" تحت.</div>'}
                <div class="space-y-3">${cards}</div>
                <button type="button" onclick="addCoffeeBreak()" class="w-full inline-flex items-center justify-center gap-1.5 text-sm font-bold text-[#6E1418] hover:text-white hover:bg-[#6E1418] bg-[#6E1418]/5 px-3 py-2.5 rounded-xl transition-colors border border-[#6E1418]/10">
                    <i data-lucide="plus" class="w-4 h-4"></i> إضافة Coffee Break
                </button>
                <button type="button" onclick="commitCoffeeBreaksFromForm()" class="w-full bg-gradient-to-r from-[#6E1418] to-[#8a1c22] text-white font-black py-3.5 rounded-2xl shadow-lg flex items-center justify-center gap-2">
                    <i data-lucide="check-circle" class="w-5 h-5 text-[#A88A45]"></i> حفظ الإعدادات
                </button>`;
            if (typeof lucide !== "undefined") refreshIcons('coffeeBreaksModal');
            autosizeAllCoffeeBreakFields();
        }

        function toggleCoffeeBreakCard(i) {
            const s = getCoffeeBreaks()[i];
            const sec = document.getElementById('coffeeBreakBody_' + i);
            const chev = document.querySelector('.cbk-chevron-' + i);
            if (!s || !sec) return;
            const opening = sec.classList.contains('hidden');
            sec.classList.toggle('hidden', !opening);
            if (chev) chev.style.transform = opening ? 'rotate(180deg)' : '';
            _coffeeBreakOpenIds = opening ? _coffeeBreakOpenIds.concat(s.id) : _coffeeBreakOpenIds.filter(id => id !== s.id);
            if (opening) sec.querySelectorAll('.cbk-item').forEach(autosizeMenuItem);
        }

        // يقرأ القيم الحالية من الفورم داخل state (من غير حفظ في السحابة)
        function _collectCoffeeBreaksFromForm() {
            const sets = getCoffeeBreaks();
            sets.forEach((s, i) => {
                if (!document.getElementById('coffeeBreakBody_' + i)) return;
                const price = document.querySelector(`.cbk-price[data-set="${i}"]`);
                if (price) s.price = parseFloat(price.value) || 0;
                s.items = Array.from(document.querySelectorAll(`.cbk-item[data-set="${i}"]`)).map(t => t.value);
                const notes = document.querySelector(`.cbk-notes[data-set="${i}"]`);
                if (notes) s.notes = notes.value;
            });
        }

        function _renumberCoffeeBreaks() {
            getCoffeeBreaks().forEach((s, i) => { s.name = 'Coffee break #' + (i + 1); });
        }

        function addCoffeeBreak() {
            _collectCoffeeBreaksFromForm();
            if (!Array.isArray(state.weddingSettings.coffeeBreaks)) state.weddingSettings.coffeeBreaks = [];
            const id = 'cb_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
            state.weddingSettings.coffeeBreaks.push({ id, name: '', price: 0, items: [''], notes: '' });
            _renumberCoffeeBreaks();
            _coffeeBreakOpenIds.push(id);
            renderCoffeeBreaksModal();
            const body = document.getElementById('coffeeBreaksBody');
            if (body) body.scrollTop = body.scrollHeight;
        }

        function removeCoffeeBreak(i) {
            const s = getCoffeeBreaks()[i];
            if (!s) return;
            if (!confirm('حذف ' + s.name + '؟ (الحجوزات القديمة اللي استخدمته مش هتتأثر)')) return;
            _collectCoffeeBreaksFromForm();
            state.weddingSettings.coffeeBreaks.splice(i, 1);
            _renumberCoffeeBreaks();
            renderCoffeeBreaksModal();
        }

        function addCoffeeBreakItem(i) {
            _collectCoffeeBreaksFromForm();
            const s = getCoffeeBreaks()[i];
            if (!s) return;
            s.items = s.items || [];
            s.items.push('');
            if (!_coffeeBreakOpenIds.includes(s.id)) _coffeeBreakOpenIds.push(s.id);
            renderCoffeeBreaksModal();
            const inputs = document.querySelectorAll(`.cbk-item[data-set="${i}"]`);
            if (inputs.length) inputs[inputs.length - 1].focus();
        }

        function removeCoffeeBreakItem(i, j) {
            _collectCoffeeBreaksFromForm();
            const s = getCoffeeBreaks()[i];
            if (!s || !s.items) return;
            s.items.splice(j, 1);
            if (!_coffeeBreakOpenIds.includes(s.id)) _coffeeBreakOpenIds.push(s.id);
            renderCoffeeBreaksModal();
        }

        async function commitCoffeeBreaksFromForm() {
            if (state.currentUserEmail !== ADMIN_EMAIL) {
                showToast('عذراً، تعديل Coffee Breaks متاح للأدمن فقط.', 'error');
                return;
            }
            _collectCoffeeBreaksFromForm();
            getCoffeeBreaks().forEach(s => { s.items = (s.items || []).map(x => String(x || '').trim()).filter(Boolean); });
            _renumberCoffeeBreaks();
            try {
                if (CLOUD_ENABLED) await db.ref('weddingSettings').set(state.weddingSettings);
                localStorage.setItem('hotel_wedding_settings', JSON.stringify(state.weddingSettings));
                showToast('✅ تم حفظ إعدادات Coffee Breaks بنجاح', 'success');
                renderCoffeeBreaksModal();
                document.querySelectorAll('.other-menu-coffee').forEach(sel => { const cur = sel.value; sel.innerHTML = coffeeBreakOptionsHtml(cur); sel.value = cur; });
            } catch (err) {
                showToast('حدث خطأ أثناء حفظ Coffee Breaks: ' + err.message, 'error');
            }
        }

        function handleGlobalBookingSubmit(e) {
            e.preventDefault();
            if (!ensureOnlineForSave()) return;
            if (!ensureSignedInForSave()) return;

            // ─── منع الإرسال المزدوج ────────────────────────────────────────
            // نقرة مزدوجة (أو تاتش سريع مرتين) على زر الحفظ كانت تسبب تنفيذ هذه
            // الدالة مرتين قبل ما نقدر نغلق المودال: التنفيذ الأول يحفظ التعديل
            // بنجاح ويصفّر state.editingBookingId، لكن التنفيذ الثاني كان يشوف
            // إن مفيش editingBookingId فيعتبرها "حجز جديد" ويضيف نسخة مطابقة
            // لنفس اليوم بنفس البيانات. الحارس ده يمنع أي تنفيذ ثاني لحد ما
            // الأول يخلص تمامًا (نجاح أو فشل بالتحقق).
            if (handleGlobalBookingSubmit._busy) return;
            handleGlobalBookingSubmit._busy = true;

            const submitBtn = e.target.querySelector('button[type="submit"]');
            if (submitBtn) submitBtn.disabled = true;

            try {
                return handleGlobalBookingSubmitInner(e);
            } finally {
                handleGlobalBookingSubmit._busy = false;
                if (submitBtn) submitBtn.disabled = false;
            }
        }

        // فحص تعارض قاعات منيو "المناسبة الخاصة الأخرى": كل منيو ليه قاعة وتاريخ ووقت،
        // ولازم القاعة تكون فاضية وقتها (قدام الحجوزات العادية ومنيوهات الحجوزات التانية).
        function _menuTimeClash(menuTime, otherStart, otherEnd) {
            if (!menuTime || !otherStart || !otherEnd) return true;           // وقت غير محدد = اليوم كله
            return menuTime >= otherStart && menuTime < otherEnd;
        }
        function findOtherMenuHallConflict(menus, ignoreId, mainHallId) {
            for (const m of (menus || [])) {
                if (!m || !m.hallId || !m.date || m.hallId === PHOTO_HALL_ID) continue;
                if (m.hallId === mainHallId) continue; // القاعة الأساسية بتتفحص في الفحص العادي
                { const _th = tempHoldBlocks(m.hallId, m.date, state.confirmingTempId); if (_th) return { menu: m, other: { companyName: (_th.company || '') + ' — حجز مؤقت' } }; }
                for (const b of state.bookings) {
                    if (ignoreId && (b.groupId === ignoreId || b.id === ignoreId)) continue;
                    // 1) حجز عادي في نفس القاعة نفس اليوم
                    if (b.hallId === m.hallId && b.startDate === m.date && _menuTimeClash(m.time, b.startTime, b.endTime)) {
                        return { menu: m, other: b };
                    }
                    // 2) منيو تاني (في حجز مناسبة تانية) في نفس القاعة نفس اليوم
                    if (b.eventType === 'other' && b.otherMenu && Array.isArray(b.otherMenu.menus) && b.hallId !== m.hallId) {
                        const hit = b.otherMenu.menus.some(om => om && om.hallId === m.hallId && om.date === m.date &&
                            (!om.time || !m.time || om.time === m.time));
                        if (hit) return { menu: m, other: b };
                    }
                }
            }
            return null;
        }

        function handleGlobalBookingSubmitInner(e) {
            const form   = e.target;
            const hallId = form.hallId.value;
            const hall   = findHall(hallId);
            if (!hall) { alert('الرجاء اختيار القاعة أولاً'); return; }

            const isEditing = !!state.editingBookingId;

            // لو الأدمن غيّر الملاحظة الخاصة بس (ومفيش أي تعديل تاني): نحفظ الملاحظة لوحدها
            // من غير ما نلمس الحجز ولا نسجّل نشاط ولا نبعت إشعار لأي مستخدم
            if (isEditing && isNotesAdmin() && form.adminNote && form.dataset.snapBase !== undefined) {
                const _nNow = form.adminNote.value.trim();
                const _nOrig = (form.dataset.adminNoteOrig || '').trim();
                if (_nNow !== _nOrig && formSnapshot(form, JSON.stringify(formImages)) === form.dataset.snapBase) {
                    saveAdminNote(state.editingBookingId, _nNow);
                    state.editingBookingId = null;
                    toggleGlobalBookingModal();
                    showToast('تم حفظ الملاحظة الخاصة (بدون تعديل الحجز)', 'success');
                    return;
                }
            }

            const bookingData = {
                hallId:      hall.id,
                hallName:    hall.name,
                companyName: form.company.value,
                phone:       form.phone.value,
                employee:    form.employee.value,
                startDate:   form.dateFrom.value,
                endDate:     form.dateTo.value,
                startTime:   form.timeFrom.value,
                endTime:     form.timeTo.value,
                notes:       form.notes.value,
                links:       getLinksFromForm(form),
                images:      formImages.slice(),
                createdBy:   isEditing
                    ? (state.bookings.find(b =>
                        b.groupId === state.editingBookingId || b.id === state.editingBookingId
                      )?.createdBy || state.currentUserEmail)
                    : state.currentUserEmail,
                createdAt:   new Date().toISOString(),
                eventType:   form.eventType ? form.eventType.value : 'normal',
                wedding:     (form.eventType && form.eventType.value === 'wedding') ? collectWeddingDataFromForm() : null,
                otherMenu:   (form.eventType && form.eventType.value === 'other') ? collectOtherMenuDataFromForm() : null
            };

            const start = new Date(bookingData.startDate);
            const end   = new Date(bookingData.endDate);
            if (end < start) { alert('تاريخ النهاية يجب أن يكون بعد تاريخ البداية'); return; }

            // ─── منع غير الأدمن من الحجز في أيام منصرمة ───────────────────
            if (!isEditing && state.currentUserEmail !== ADMIN_EMAIL && isPastDateStr(bookingData.startDate)) {
                alert('عذراً، لا يمكنك إضافة حجز في يوم منصرم. هذه الصلاحية للأدمن فقط.');
                return;
            }

            // Build new dates list
            const newDates = [];
            let cur = new Date(start);
            while (cur <= end) {
                newDates.push(cur.toISOString().split('T')[0]);
                cur.setDate(cur.getDate() + 1);
            }

            // تأكيد حجز مؤقت: الأيام اللي اتشالت من الحجز المؤقت (أيام منفصلة) ما بتتحجزش
            const _confirmTemp = (!isEditing && state.confirmingTempId && TEMP_BOOKINGS[state.confirmingTempId] && tempIsHeld(TEMP_BOOKINGS[state.confirmingTempId]))
                ? state.confirmingTempId : null;
            if (_confirmTemp) {
                const _exDays = tempExcludedDays(_confirmTemp);
                for (let _i = newDates.length - 1; _i >= 0; _i--) { if (_exDays.has(newDates[_i])) newDates.splice(_i, 1); }
                if (!newDates.length) { alert('كل أيام الحجز المؤقت مستبعدة — اختر تواريخ فيها أيام فعلية.'); return; }
            }

            // Conflict check – ignore all days in the group being edited
            for (const ds of newDates) {
                if (checkConflict(bookingData.hallId, ds, bookingData.startTime, bookingData.endTime, state.editingBookingId, true)) {
                    alert('عذراً، يوجد حجز مسبق يوم ' + ds + ' في ' + bookingData.hallName + '.');
                    return;
                }
            }

            // Conflict check – قاعات المنيو في المناسبة الخاصة (قاعة مختلفة عن القاعة الأساسية)
            if (bookingData.eventType === 'other' && bookingData.otherMenu) {
                const _mc = findOtherMenuHallConflict(bookingData.otherMenu.menus, state.editingBookingId, bookingData.hallId);
                if (_mc) {
                    const _d = _mc.menu.date ? _mc.menu.date.split('-').reverse().join('/') : '';
                    alert('عذراً، ' + (_mc.menu.hallName || 'القاعة') + ' محجوزة يوم ' + _d + (_mc.other.companyName ? ' (حجز: ' + _mc.other.companyName + ')' : '') + ' — غيّر قاعة المنيو أو الوقت.');
                    return;
                }
            }

            const groupId = isEditing
                ? state.editingBookingId
                : String(Date.now()) + '_' + Math.random().toString(36).slice(2);

            let _editOldDays = null; // لقطة من أيام الحجز قبل التعديل (لسجل التعديلات)
            if (isEditing) {
                // ── Smart merge ──────────────────────────────────────────────
                // 1. Find all existing days of this group
                const existingGroupDays = state.bookings.filter(b =>
                    b.groupId === groupId || b.id === groupId
                );
                const existingDates = existingGroupDays.map(b => b.startDate);
                _editOldDays = existingGroupDays.map(d => ({ ...d }));

                // 2. Remove days that are no longer in the new range
                const idsToRemove = existingGroupDays
                    .filter(b => !newDates.includes(b.startDate))
                    .map(b => b.id);
                // نسجّل كل يوم بيتشال بسبب تعديل النطاق كـ "حذف" في السجل، عشان
                // إشعار "تم حذف حجز بواسطة..." يقدر ينسب العملية لصاحبها الصحيح بدل ما يفشل يلاقي اسم
                existingGroupDays
                    .filter(b => idsToRemove.includes(b.id))
                    .forEach(b => {
                        state.activityLogs.unshift({
                            type:         'حذف',
                            company:      b.companyName,
                            hallName:     b.hallName || '',
                            user:         state.currentUserEmail,
                            bookingId:    b.id || '',
                            startDate:    b.startDate || '',
                            date:         new Date().toLocaleDateString('ar-EG'),
                            time:         new Date().toLocaleTimeString('ar-EG'),
                            isoTimestamp: new Date().toISOString()
                        });
                    });
                idsToRemove.forEach(did => state.pendingDeletions.push(did));
                state.bookings = state.bookings.filter(b => !idsToRemove.includes(b.id));

                // 3. Update shared metadata on all remaining group days
                state.bookings = state.bookings.map(b => {
                    if (b.groupId === groupId || b.id === groupId) {
                        return {
                            ...b,
                            hallId:        bookingData.hallId,
                            hallName:      bookingData.hallName,
                            companyName:   bookingData.companyName,
                            phone:         bookingData.phone,
                            employee:      bookingData.employee,
                            startTime:     bookingData.startTime,
                            endTime:       bookingData.endTime,
                            notes:         bookingData.notes,
                            links:         bookingData.links,
                            images:        bookingData.images,
                            eventType:     bookingData.eventType,
                            wedding:       bookingData.wedding,
                            otherMenu:     bookingData.otherMenu,
                            originalRange: bookingData.startDate + ' to ' + bookingData.endDate,
                            _isDirty:      true
                        };
                    }
                    return b;
                });

                // 4. Add new days that didn't exist before
                // Reuse removed IDs when possible to avoid orphan records on the server
                const datesToAdd = newDates.filter(d => !existingDates.includes(d));
                const reuseIds = idsToRemove.slice(); // IDs freed up from step 2
                let dayIndex = existingGroupDays.length;
                datesToAdd.forEach(ds => {
                    let newId;
                    if (reuseIds.length > 0) {
                        // Reuse an old ID: remove it from pendingDeletions and update in-place
                        newId = reuseIds.shift();
                        state.pendingDeletions = state.pendingDeletions.filter(pid => pid !== newId);
                    } else {
                        newId = groupId + '_d' + dayIndex;
                        dayIndex++;
                    }
                    state.bookings.push({
                        ...bookingData,
                        id:            newId,
                        groupId:       groupId,
                        startDate:     ds,
                        originalRange: bookingData.startDate + ' to ' + bookingData.endDate,
                        _isDirty:      true
                    });
                });

            } else {
                // ── New booking: create all days ─────────────────────────────
                newDates.forEach((ds, dayIndex) => {
                    state.bookings.push({
                        ...bookingData,
                        id:            groupId + '_d' + dayIndex,
                        groupId:       groupId,
                        startDate:     ds,
                        originalRange: bookingData.startDate + ' to ' + bookingData.endDate,
                        _isDirty:      true
                    });
                });
            }

            const logType = isEditing ? 'تعديل' : 'إضافة';
            const _fmtD2 = bookingData.startDate ? bookingData.startDate.split('-').reverse().join('/') : '';
            const logMsg  = 'تم ' + logType + ' حجز - ' + bookingData.companyName + ' - بتاريخ ' + _fmtD2;
            // رسالة النجاح والإشعار بيظهروا بعد تأكيد الحفظ على السيرفر (مش بمجرد الحفظ المحلي) — شوف _confirmBookingSavedOnServer

            state.activityLogs.unshift({
                type:         logType,
                company:      bookingData.companyName,
                hallName:     bookingData.hallName || '',
                user:         state.currentUserEmail,
                date:         new Date().toLocaleDateString('ar-EG'),
                time:         new Date().toLocaleTimeString('ar-EG'),
                isoTimestamp: new Date().toISOString()
            });

            if (isEditing && _editOldDays) {
                logEditedBookingToCloud(_editOldDays, state.bookings.filter(b => b.groupId === groupId || b.id === groupId), 'تعديل');
            }

            // الملاحظة الخاصة (أدمن بس): بتتحفظ في عقدة منفصلة ومش بتدخل في الحجز ولا الإشعارات
            if (isNotesAdmin() && form.adminNote) {
                const _noteNow = form.adminNote.value.trim();
                const _noteOrig = (form.dataset.adminNoteOrig || '').trim();
                if (_noteNow !== _noteOrig) saveAdminNote(groupId, _noteNow);
            }

            state.editingBookingId = null;
            // الحجز المؤقت اتحوّل لحجز فعلي: نقفله (status=confirmed) — الحجز الفعلي بيتكتب في bookings بالطريقة العادية (ومنها إشعار الأندرويد)
            if (_confirmTemp) { _tempResolve(_confirmTemp, 'confirmed').catch(() => {}); state.confirmingTempId = null; }
            saveLocal();
            _confirmBookingSavedOnServer(groupId, logMsg, bookingData.startDate);
            toggleGlobalBookingModal();
            render();
        }

        // ─── تأكيد الحفظ على السيرفر قبل إظهار "تم إضافة/تعديل حجز" ───────────────
        // المزامنة (syncToCloud) بعد نجاح الكتابة بتستبدل state.bookings بنسخة السيرفر
        // (من غير علامة _isDirty). فبنراقب الحجز: لما كل أيامه تبقى موجودة وغير معلّقة = اتحفظ فعلًا.
        // لو عدّى المهلة من غير تأكيد: تحذير إن الحجز محفوظ على الجهاز بس وهيترفع تلقائيًا. (عرض فقط — مفيش لمس لكود المزامنة)
        function _confirmBookingSavedOnServer(groupId, msg, startDate) {
            const TIMEOUT_MS = 20000, STEP_MS = 400;
            const t0 = Date.now();
            const grp = () => state.bookings.filter(b => b.groupId === groupId || b.id === groupId);
            (function poll() {
                const g = grp();
                if (!g.length) return; // اتحذف/اتنقل قبل التأكيد — مفيش حاجة نعلن عنها
                if (!g.some(b => b._isDirty) && !state.isSyncing) {
                    addNotification(msg, 'add', startDate);
                    showToast(msg + ' ✓ (تم الحفظ على السيرفر)', 'success', startDate);
                    return;
                }
                if (Date.now() - t0 >= TIMEOUT_MS) {
                    showToast('⚠️ لم يتأكد حفظ الحجز على السيرفر بعد — محفوظ على جهازك وسيُرفع تلقائيًا. لا تغلق التطبيق وتأكد من الاتصال.', 'error');
                    return;
                }
                setTimeout(poll, STEP_MS);
            })();
        }


        // نسخة عامة لنفس الفكرة (للحذف والنقل): isDone() ترجّع true = اتأكد، false = لسه معلّق، null = مفيش داعي نعلن (الحجز اتغيّر/اختفى)
        function _confirmServerOp(isDone, msg, toastType, date, notifType, what) {
            const TIMEOUT_MS = 20000, STEP_MS = 400;
            const t0 = Date.now();
            (function poll() {
                const r = isDone();
                if (r === null) return;
                if (r && !state.isSyncing) {
                    addNotification(msg, notifType, date || undefined);
                    showToast(msg + ' ✓ (تم على السيرفر)', toastType, date || undefined);
                    return;
                }
                if (Date.now() - t0 >= TIMEOUT_MS) {
                    showToast('⚠️ لم يتأكد ' + what + ' على السيرفر بعد — تم على جهازك وسيُرفع تلقائيًا. لا تغلق التطبيق وتأكد من الاتصال.', 'error');
                    return;
                }
                setTimeout(poll, STEP_MS);
            })();
        }

        // ─── الحجوزات المحذوفة (من الشيت المنفصل) ──────────────────────
        async function toggleDeletedBookingsModal() {
            const modal = document.getElementById('deletedBookingsModal');
            if (modal.classList.contains('hidden')) {
                modal.classList.remove('hidden');
                if (typeof lucide !== "undefined") refreshIcons();
                await loadDeletedBookings();
            } else {
                modal.classList.add('hidden');
            }
        }

        // تجميع أيام الحجز المتعدد اللي اتحذف "بالكامل" مرة واحدة في سجل واحد (من - إلى).
        // ده على مستوى العرض فقط: السجلات في قاعدة البيانات بتفضل زي ما هي (سجل لكل يوم).
        // اللي اتحذف "يوم واحد" بيفضل ظاهر لوحده زي ما هو.
        function groupDeletedRecords(records) {
            const out = [];
            const clusters = {}; // groupId -> [cluster]
            const ts = r => r.deletedAt ? new Date(r.deletedAt).getTime() : NaN;
            records.forEach(r => {
                // السجلات القديمة ممكن تكون من غير groupId: نستنتجه من bookingId (الشكل: <groupId>_d0, _d1 ...)
                const gk = r.groupId || (r.bookingId && String(r.bookingId).indexOf('_d') > 0 ? String(r.bookingId).split('_d')[0] : '');
                if (!String(r.deleteType || '').includes('بالكامل') || !gk) { out.push(r); return; }
                const t = ts(r);
                const list = clusters[gk] || (clusters[gk] = []);
                let c = list.find(x => {
                    if (x.rec.deletedBy !== r.deletedBy) return false;
                    if (isNaN(t) && isNaN(x.t)) return true;
                    return Math.abs(t - x.t) <= 300000;
                });
                if (!c) {
                    const merged = Object.assign({}, r, { keys: [r.key], dates: [], daysCount: 0 });
                    c = { rec: merged, t: t };
                    list.push(c);
                    out.push(merged);
                } else {
                    c.rec.keys.push(r.key);
                }
                c.rec.daysCount++;
                if (r.startDate) c.rec.dates.push(r.startDate);
                const e = r.endDate || r.startDate;
                if (r.startDate && (!c.rec.startDate || r.startDate < c.rec.startDate)) c.rec.startDate = r.startDate;
                if (e && (!c.rec.endDate || e > c.rec.endDate)) c.rec.endDate = e;
            });
            return out;
        }

        // نص "من → إلى" مع عدد الأيام للسجل المجمّع
        function fmtDeletedRange(r, fmtDate) {
            if (!r.startDate) return '—';
            const base = (r.endDate && r.endDate !== r.startDate)
                ? `${fmtDate(r.startDate)} → ${fmtDate(r.endDate)}`
                : fmtDate(r.startDate);
            return (r.daysCount > 1) ? `${base} (${r.daysCount} أيام)` : base;
        }

        async function loadDeletedBookings() {
            const deleteColHead = document.getElementById('deletedBookingsDeleteColHead');
            const isAdminUser = state.currentUserEmail === ADMIN_EMAIL;
            if (deleteColHead) deleteColHead.classList.toggle('hidden', !isAdminUser);
            const bulkBtn = document.getElementById('deletedBookingsBulkDeleteBtn');
            if (bulkBtn) {
                bulkBtn.classList.toggle('hidden', !isAdminUser);
                bulkBtn.classList.toggle('flex', isAdminUser);
            }
            const tbody = document.getElementById('deletedBookingsTableBody');
            const _cardsLoading = document.getElementById('deletedBookingsCards');
            if (_cardsLoading) _cardsLoading.innerHTML = `
                <div class="text-center py-12 text-slate-400 font-bold">
                    <div class="flex flex-col items-center gap-3">
                        <i data-lucide="loader-2" class="w-8 h-8 text-slate-300 animate-spin"></i>
                        <span>جاري تحميل الحجوزات المحذوفة...</span>
                    </div>
                </div>`;
            tbody.innerHTML = `
                <tr><td colspan="9" class="text-center py-12 text-slate-400 font-bold">
                    <div class="flex flex-col items-center gap-3">
                        <i data-lucide="loader-2" class="w-8 h-8 text-slate-300 animate-spin"></i>
                        <span>جاري تحميل الحجوزات المحذوفة...</span>
                    </div>
                </td></tr>`;
            if (typeof lucide !== "undefined") refreshIcons();

            let records = [];
            try {
                if (CLOUD_ENABLED) {
                    const snap = await db.ref('deletedBookings').once('value');
                    const val = snap.val() || {};
                    records = Object.entries(val).map(([key, r]) => ({
                        key:        key,
                        serverTime: r.deletedAt || '',
                        deletedAt:  r.deletedAt || '',
                        deletedBy:  r.deletedBy || '',
                        deleteType: r.deleteType || '',
                        company:    r.companyName || '',
                        phone:      r.phone || '',
                        hallName:   r.hallName || '',
                        startDate:  r.startDate || '',
                        endDate:    r.endDate || '',
                        startTime:  r.startTime || '',
                        endTime:    r.endTime || '',
                        notes:      r.notes || '',
                        bookingId:  r.bookingId || '',
                        groupId:    r.groupId || ''
                    }));
                }
            } catch (e) {
                // في حالة الخطأ نعرض القائمة فارغة بدل تعطيل الواجهة
                records = [];
            }

            // ترتيب من الأحدث للأقدم
            records.sort((a, b) => {
                const tsA = a.deletedAt || '';
                const tsB = b.deletedAt || '';
                if (tsA && tsB) return tsB.localeCompare(tsA);
                if (tsA) return -1;
                if (tsB) return 1;
                return 0;
            });

            records = groupDeletedRecords(records);
            window._allDeletedBookings = records;

            const searchInput = document.getElementById('deletedBookingsSearchInput');
            if (searchInput) searchInput.value = '';

            renderDeletedBookingsTable(records);
        }

        function renderDeletedBookingsTable(records) {
            const tbody = document.getElementById('deletedBookingsTableBody');
            const cardsBox = document.getElementById('deletedBookingsCards');
            const badge = document.getElementById('deletedBookingsCountBadge');
            if (badge) badge.textContent = records.length + ' حجز محذوف';
            const isAdminUser = state.currentUserEmail === ADMIN_EMAIL;

            if (!records || records.length === 0) {
                tbody.innerHTML = `
                    <tr><td colspan="9" class="text-center py-16 text-slate-400 font-bold">
                        <div class="flex flex-col items-center gap-3">
                            <i data-lucide="inbox" class="w-12 h-12 text-slate-300"></i>
                            <span>لا توجد حجوزات محذوفة حتى الآن</span>
                        </div>
                    </td></tr>`;
                if (cardsBox) cardsBox.innerHTML = `
                    <div class="col-span-full text-center py-16 text-slate-400 font-bold">
                        <div class="flex flex-col items-center gap-3">
                            <i data-lucide="inbox" class="w-12 h-12 text-slate-300"></i>
                            <span>لا توجد حجوزات محذوفة حتى الآن</span>
                        </div>
                    </div>`;
                if (typeof lucide !== "undefined") refreshIcons();
                return;
            }

            const fmtDate = d => d ? String(d).split('-').reverse().join('/') : '—';

            // عرض الموبايل: كروت بدل الجدول
            if (cardsBox) {
                const escAttr = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
                const cardsHtml = records.map((r, i) => {
                    let tsDate = '—', tsTime = '';
                    if (r.deletedAt) {
                        try {
                            const d = new Date(r.deletedAt);
                            tsDate = d.toLocaleDateString('ar-EG', { year: 'numeric', month: '2-digit', day: '2-digit' });
                            tsTime = d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
                        } catch (e) { /* تجاهل */ }
                    }
                    const dateRange = fmtDeletedRange(r, fmtDate);
                    const typeColor = r.deleteType === 'الحجز بالكامل'
                        ? 'bg-red-100 text-red-700 border border-red-200'
                        : 'bg-orange-100 text-orange-700 border border-orange-200';
                    return `
                        <div class="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm" style="border-right: 4px solid #6E1418;">
                            <div class="flex items-start justify-between gap-2">
                                <div class="flex items-start gap-2 min-w-0">
                                    ${isAdminUser ? `<input type="checkbox" class="deletedBookingRowCheckbox mt-1 shrink-0" data-key="${escAttr((r.keys || [r.key]).join(','))}" onchange="updateDeletedBookingsSelectAllState()">` : ''}
                                    <div class="font-black text-[#6E1418] text-sm leading-snug min-w-0 break-words">${r.company || '—'}</div>
                                </div>
                                <span class="inline-flex items-center gap-1 text-[11px] font-black px-2.5 py-1 rounded-lg shrink-0 ${typeColor}">
                                    <i data-lucide="trash-2" class="w-3 h-3 shrink-0"></i>${r.deleteType || '—'}
                                </span>
                            </div>
                            <div class="mt-3 grid grid-cols-2 gap-2">
                                <div class="bg-slate-50 rounded-xl px-3 py-2">
                                    <div class="text-[10px] font-bold text-slate-400">القاعة</div>
                                    <div class="text-xs font-black text-slate-600 mt-0.5">${r.hallName || '—'}</div>
                                </div>
                                <div class="bg-slate-50 rounded-xl px-3 py-2">
                                    <div class="text-[10px] font-bold text-slate-400">الهاتف</div>
                                    <div class="text-xs font-black text-slate-600 mt-0.5" dir="ltr" style="text-align:right;">${r.phone || '—'}</div>
                                </div>
                                <div class="bg-slate-50 rounded-xl px-3 py-2 col-span-2">
                                    <div class="text-[10px] font-bold text-slate-400">تاريخ الحجز</div>
                                    <div class="text-xs font-black text-slate-600 mt-0.5">${dateRange}</div>
                                </div>
                            </div>
                            <div class="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                                <div class="flex items-center gap-2 min-w-0">
                                    <div class="w-6 h-6 rounded-full bg-slate-100 flex items-center justify-center shrink-0 text-slate-500 font-black text-[11px] border border-slate-200">${r.deletedBy ? r.deletedBy.charAt(0).toUpperCase() : '?'}</div>
                                    <div class="min-w-0">
                                        <div class="text-[11px] font-bold text-slate-600 truncate whitespace-nowrap" dir="ltr" style="text-align:right;">${r.deletedBy ? String(r.deletedBy).split('@')[0] : '—'}</div>
                                        <div class="text-[10px] text-slate-400 font-medium">${tsDate} ${tsTime}</div>
                                    </div>
                                </div>
                                ${isAdminUser ? `
                                <button onclick="deleteDeletedBookingRecord('${escAttr((r.keys || [r.key]).join(','))}')" class="w-8 h-8 inline-flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all shrink-0" title="حذف هذا السجل نهائياً">
                                    <i data-lucide="trash-2" class="w-4 h-4"></i>
                                </button>` : ''}
                            </div>
                        </div>`;
                }).join('');
                const selectAllRow = isAdminUser ? `
                    <label class="col-span-full flex items-center gap-2 px-1 text-xs font-bold text-slate-500 cursor-pointer">
                        <input type="checkbox" id="deletedBookingsSelectAllMobile" onchange="toggleSelectAllDeletedBookings(this)">
                        تحديد الكل
                    </label>` : '';
                cardsBox.innerHTML = selectAllRow + cardsHtml;
            }

            tbody.innerHTML = records.map((r, i) => {
                let tsDate = '—', tsTime = '';
                if (r.deletedAt) {
                    try {
                        const d = new Date(r.deletedAt);
                        tsDate = d.toLocaleDateString('ar-EG', { year: 'numeric', month: '2-digit', day: '2-digit' });
                        tsTime = d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
                    } catch (e) { /* تجاهل */ }
                }

                const dateRange = fmtDeletedRange(r, fmtDate);

                const typeColor = r.deleteType === 'الحجز بالكامل'
                    ? 'bg-red-100 text-red-700 border border-red-200'
                    : 'bg-orange-100 text-orange-700 border border-orange-200';

                return `
                    <tr class="hover:bg-slate-50 transition-colors border-b border-slate-50 group">
                        <td class="px-3 py-3 text-center w-8">
                            <input type="checkbox" class="deletedBookingRowCheckbox" data-key="${(r.keys || [r.key]).join(',')}" onchange="updateDeletedBookingsSelectAllState()">
                        </td>
                        <td class="px-3 py-3 text-xs font-bold text-slate-300 text-center w-8 group-hover:text-slate-500">${records.length - i}</td>
                        <td class="px-3 py-3">
                            <span class="inline-flex items-center gap-1.5 text-xs font-black px-3 py-1.5 rounded-lg ${typeColor} whitespace-nowrap">
                                <i data-lucide="trash-2" class="w-3 h-3 shrink-0"></i>
                                ${r.deleteType || '—'}
                            </span>
                        </td>
                        <td class="px-3 py-3 font-bold text-[#6E1418] text-sm max-w-[160px]">
                            <div class="truncate" title="${(r.company || '').replace(/"/g, '&quot;')}">${r.company || '—'}</div>
                        </td>
                        <td class="px-3 py-3 text-sm font-medium text-slate-600 whitespace-nowrap" style="direction:ltr; text-align:right;">${r.phone || '—'}</td>
                        <td class="px-3 py-3 text-sm font-medium text-slate-600 whitespace-nowrap">${r.hallName || '—'}</td>
                        <td class="px-3 py-3 text-sm font-medium text-slate-600 whitespace-nowrap">${dateRange}</td>
                        <td class="px-3 py-3">
                            <div class="font-bold text-slate-700 text-sm">${tsDate}</div>
                            <div class="text-xs text-slate-400 font-mono mt-0.5">${tsTime}</div>
                        </td>
                        <td class="px-3 py-3">
                            <div class="flex items-center gap-2">
                                <div class="w-7 h-7 rounded-full bg-slate-100 flex items-center justify-center shrink-0 text-slate-500 font-black text-xs border border-slate-200">
                                    ${r.deletedBy ? r.deletedBy.charAt(0).toUpperCase() : '?'}
                                </div>
                                <span class="text-xs font-bold text-slate-600 whitespace-nowrap" style="direction:ltr;" title="${r.deletedBy ? String(r.deletedBy).split('@')[0] : ''}">${r.deletedBy ? String(r.deletedBy).split('@')[0] : '—'}</span>
                            </div>
                        </td>
                        ${isAdminUser ? `
                        <td class="px-3 py-3 text-center">
                            <button onclick="deleteDeletedBookingRecord('${(r.keys || [r.key]).join(',')}')" class="w-8 h-8 inline-flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all" title="حذف هذا السجل نهائياً">
                                <i data-lucide="trash-2" class="w-4 h-4"></i>
                            </button>
                        </td>` : ''}
                    </tr>
                `;
            }).join('');

            if (typeof lucide !== "undefined") refreshIcons();

            const selectAllBox = document.getElementById('deletedBookingsSelectAll');
            if (selectAllBox) selectAllBox.checked = false;
            updateDeletedBookingsSelectAllState();
        }

        // الجدول (ديسكتوب) والكروت (موبايل) بيتعملوا الاتنين، والمخفي منهم بنتجاهله
        function getVisibleDeletedBoxes(onlyChecked) {
            return Array.from(document.querySelectorAll('.deletedBookingRowCheckbox'))
                .filter(cb => cb.offsetParent !== null && (!onlyChecked || cb.checked));
        }

        // تحديد / إلغاء تحديد كل الصفوف الظاهرة حالياً في جدول/كروت الحجوزات المحذوفة
        function toggleSelectAllDeletedBookings(checkbox) {
            getVisibleDeletedBoxes().forEach(cb => {
                cb.checked = checkbox.checked;
            });
            updateDeletedBookingsSelectAllState();
        }

        // مزامنة حالة "تحديد الكل" وعدّاد الأزرار عند تغيير أي checkbox فردي
        function updateDeletedBookingsSelectAllState() {
            const rowBoxes = getVisibleDeletedBoxes();
            const allChecked = rowBoxes.length > 0 && rowBoxes.every(cb => cb.checked);
            ['deletedBookingsSelectAll', 'deletedBookingsSelectAllMobile'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.checked = allChecked;
            });
            const checkedCount = getVisibleDeletedBoxes(true).length;
            const countEl = document.getElementById('deletedBookingsSelectedCount');
            if (countEl) countEl.textContent = checkedCount;
            const bulkBtn = document.getElementById('deletedBookingsBulkDeleteBtn');
            if (bulkBtn && state.currentUserEmail === ADMIN_EMAIL) {
                bulkBtn.disabled = checkedCount === 0;
                bulkBtn.classList.toggle('opacity-50', checkedCount === 0);
                bulkBtn.classList.toggle('cursor-not-allowed', checkedCount === 0);
            }
        }

        function filterDeletedBookings() {
            const q = (document.getElementById('deletedBookingsSearchInput').value || '').trim().toLowerCase();
            if (!window._allDeletedBookings) return;
            const filtered = !q
                ? window._allDeletedBookings
                : window._allDeletedBookings.filter(r =>
                    (r.company    || '').toLowerCase().includes(q) ||
                    (r.phone      || '').toLowerCase().includes(q) ||
                    (r.hallName   || '').toLowerCase().includes(q) ||
                    (r.deletedBy  || '').toLowerCase().includes(q) ||
                    (r.deleteType || '').toLowerCase().includes(q) ||
                    (r.startDate  || '').toLowerCase().includes(q) ||
                    (r.dates || []).some(d => String(d).toLowerCase().includes(q))
                );
            renderDeletedBookingsTable(filtered);
        }

        // حذف سجل حجز محذوف نهائياً من عقدة deletedBookings (للأدمن فقط)
        async function deleteDeletedBookingRecord(key) {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            if (!key) return;
            // السجل المجمّع (حجز متعدد الأيام) مفتاحه عدة مفاتيح مفصولة بفاصلة
            const keys = String(key).split(',').filter(Boolean);
            const multi = keys.length > 1;
            if (!confirm(multi
                ? `هل أنت متأكد من حذف هذا السجل (${keys.length} أيام) نهائياً من سجل الحجوزات المحذوفة؟\nلا يمكن التراجع عن هذا الإجراء.`
                : 'هل أنت متأكد من حذف هذا السجل نهائياً من سجل الحجوزات المحذوفة؟\nلا يمكن التراجع عن هذا الإجراء.')) return;

            try {
                if (CLOUD_ENABLED) {
                    const updates = {};
                    keys.forEach(k => { updates['deletedBookings/' + k] = null; });
                    await db.ref().update(updates);
                }
                if (window._allDeletedBookings) {
                    const keysSet = new Set(keys);
                    window._allDeletedBookings = window._allDeletedBookings.filter(r => !(r.keys || [r.key]).some(k => keysSet.has(k)));
                }
                filterDeletedBookings();
                showToast('تم حذف السجل نهائياً', 'success');
            } catch (err) {
                console.error('Delete deleted-booking record error:', err);
                showToast('حدث خطأ أثناء حذف السجل: ' + err.message, 'error');
            }
        }

        // حذف مجموعة سجلات محددة دفعة واحدة من عقدة deletedBookings (للأدمن فقط)
        async function deleteSelectedDeletedBookings() {
            if (state.currentUserEmail !== ADMIN_EMAIL) return;
            const keys = getVisibleDeletedBoxes(true)
                .flatMap(cb => String(cb.dataset.key || '').split(','))
                .filter(Boolean);
            if (keys.length === 0) return;
            if (!confirm(`هل أنت متأكد من حذف ${keys.length} سجل نهائياً من سجل الحجوزات المحذوفة؟\nلا يمكن التراجع عن هذا الإجراء.`)) return;

            try {
                if (CLOUD_ENABLED) {
                    const updates = {};
                    keys.forEach(k => { updates['deletedBookings/' + k] = null; });
                    await db.ref().update(updates);
                }
                if (window._allDeletedBookings) {
                    const keysSet = new Set(keys);
                    window._allDeletedBookings = window._allDeletedBookings.filter(r => !(r.keys || [r.key]).some(k => keysSet.has(k)));
                }
                filterDeletedBookings();
                showToast(`تم حذف ${keys.length} سجل نهائياً`, 'success');
            } catch (err) {
                console.error('Bulk delete deleted-bookings error:', err);
                showToast('حدث خطأ أثناء حذف السجلات المحددة: ' + err.message, 'error');
            }
        }

        // ─── الأرشيف الشهري ─────────────────────────────────────────────
        // الفكرة: بدل تحميل كل الحجوزات (بما فيها الشهور القديمة) في كل مرة يُفتح
        // فيها التطبيق، يمكن أرشفة شهر كامل بكل تفاصيله في عقدة منفصلة بالسحابة
        // (archive/{monthKey})، فتُحذف من عقدة bookings الرئيسية التي تُحمَّل دائماً،
        // ولا يتم تحميل بيانات الأرشيف إلا عند فتح نافذة الأرشيف صراحة أو عرض شهر بعينه.
        function monthKeyOf(dateStr) {
            return (dateStr || '').slice(0, 7); // "YYYY-MM"
        }

        function monthKeyLabel(monthKey) {
            const parts = (monthKey || '').split('-').map(Number);
            const y = parts[0], m = parts[1];
            if (!y || !m) return monthKey;
            const d = new Date(y, m - 1, 1);
            return d.toLocaleDateString('ar-EG', { year: 'numeric', month: 'long' });
        }

        function currentMonthKey() {
            const now = new Date();
            return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        }

        // الأشهر القابلة للأرشفة: أشهر ماضية بالكامل (قبل الشهر الحالي) وبها حجوزات نشطة
        function getArchivableMonths() {
            const nowKey = currentMonthKey();
            const counts = {};
            state.bookings.forEach(b => {
                const mk = monthKeyOf(b.startDate);
                if (!mk || mk >= nowKey) return;
                counts[mk] = (counts[mk] || 0) + 1;
            });
            return Object.entries(counts)
                .map(([monthKey, count]) => ({ monthKey, count }))
                .sort((a, b) => b.monthKey.localeCompare(a.monthKey));
        }

        // خاصية الأرشفة/الاستعادة/الحذف النهائي مقصورة على الأدمن فقط.
        // بقية المستخدمين والزوار يمكنهم فقط تصفح الأرشيف وعرض تفاصيله.
        function isArchiveAdmin() {
            return state.currentUserEmail === ADMIN_EMAIL;
        }

        async function toggleArchiveModal() {
            const modal = document.getElementById('archiveModal');
            const newSection = document.getElementById('archiveNewSection');
            if (newSection) newSection.style.display = isArchiveAdmin() ? '' : 'none';
            if (modal.classList.contains('hidden')) {
                modal.classList.remove('hidden');
                if (typeof lucide !== "undefined") refreshIcons();
                if (isArchiveAdmin()) populateArchivableMonthsSelect();
                await loadArchiveIndex();
            } else {
                modal.classList.add('hidden');
            }
        }

        function populateArchivableMonthsSelect() {
            const select = document.getElementById('archiveMonthSelect');
            if (!select) return;
            const months = getArchivableMonths();
            if (months.length === 0) {
                select.innerHTML = `<option value="">لا توجد أشهر سابقة قابلة للأرشفة</option>`;
                select.disabled = true;
                return;
            }
            select.disabled = false;
            select.innerHTML = months.map(m =>
                `<option value="${m.monthKey}">${monthKeyLabel(m.monthKey)} — ${m.count} حجز</option>`
            ).join('');
        }

        function confirmArchiveSelectedMonth() {
            if (!isArchiveAdmin()) return;
            const select = document.getElementById('archiveMonthSelect');
            const monthKey = select && select.value;
            if (!monthKey) return;
            const label = monthKeyLabel(monthKey);
            const count = state.bookings.filter(b => monthKeyOf(b.startDate) === monthKey).length;
            if (count === 0) return;
            if (!confirm(
                `سيتم أرشفة ${count} حجز من شهر ${label}.\n` +
                `ستُنقل هذه الحجوزات خارج القائمة النشطة لتسريع فتح التطبيق، ويمكن الاطلاع عليها أو استعادتها من الأرشيف في أي وقت.\n\n` +
                `هل تريد المتابعة؟`
            )) return;
            archiveMonthNow(monthKey, label);
        }

        async function archiveMonthNow(monthKey, label) {
            if (!isArchiveAdmin()) return;
            const toArchive = state.bookings.filter(b => monthKeyOf(b.startDate) === monthKey);
            if (toArchive.length === 0) { showToast('لا توجد حجوزات في هذا الشهر', 'error'); return; }

            showSync(`جاري أرشفة شهر ${label} ...`);
            try {
                const meta = {
                    monthKey,
                    label,
                    count: toArchive.length,
                    archivedAt: new Date().toISOString(),
                    archivedBy: state.currentUserEmail || ''
                };
                // نكتب أولاً نسخة الأرشيف الكاملة، ثم فهرس خفيف منفصل يُستخدم لعرض
                // قائمة الأشهر المؤرشفة دون الحاجة لتحميل كل تفاصيل الحجوزات
                // ملاحظات الأدمن الخاصة: بتتنقل لعقدة أرشيف خاصة (adminNotesArchive) عشان متبانش لغير الأدمن
                const _allNotesSnap = await db.ref('adminNotes').once('value');
                const _allNotes = _allNotesSnap.val() || {};
                const _archNotes = {};
                toArchive.forEach(b => { const k = bookingNoteKey(b); if (k && _allNotes[k]) _archNotes[k] = _allNotes[k]; });
                await Promise.all([
                    db.ref('archive/' + monthKey).set(toArchive),
                    db.ref('archiveIndex/' + monthKey).set(meta),
                    Object.keys(_archNotes).length ? db.ref('adminNotesArchive/' + monthKey).set(_archNotes) : Promise.resolve()
                ]);
                _writeArchiveEvent('archive', monthKey, label, toArchive.length);

                // إزالتها من القائمة النشطة محلياً. لازم تُسجَّل كـ"حذف معلّق" (نفس آلية
                // حذف الحجوزات العادية) وإلا فمنطق المزامنة هيرجعها تاني من نسخة السحابة
                // القديمة لعقدة bookings، لأنها لسه موجودة هناك ولم تُعتبر "معدّلة محليًا"
                toArchive.forEach(b => state.pendingDeletions.push(b.id));
                state.bookings = state.bookings.filter(b => monthKeyOf(b.startDate) !== monthKey);
                // الملاحظة تتشال من النشطة بس لو مفيش أيام تانية من نفس الحجز لسه نشطة (حجز بيعدّي على شهرين)
                Object.keys(_archNotes).forEach(k => {
                    if (!state.bookings.some(b => bookingNoteKey(b) === k)) {
                        delete ADMIN_NOTES[k];
                        db.ref('adminNotes/' + k).remove().catch(() => {});
                    }
                });
                saveLocal();

                showToast(`تمت أرشفة ${toArchive.length} حجز من شهر ${label} ✓`, 'success');
                populateArchivableMonthsSelect();
                await loadArchiveIndex();
                render();
                if (!document.getElementById('archiveModal').classList.contains('hidden')) {
                    document.getElementById('archiveModal').classList.remove('hidden');
                }
            } catch (e) {
                console.error(e);
                showSync("فشلت الأرشفة: " + e.message, true);
            } finally {
                setTimeout(() => { const s = document.getElementById('sync-status'); if (s) s.style.display = 'none'; }, 3000);
            }
        }

        async function loadArchiveIndex() {
            const container = document.getElementById('archivedMonthsList');
            if (!container) return;
            container.innerHTML = `
                <div class="text-center py-8 text-slate-400 font-bold flex flex-col items-center gap-3">
                    <i data-lucide="loader-2" class="w-7 h-7 text-slate-300 animate-spin"></i>
                    <span>جاري تحميل قائمة الأشهر المؤرشفة...</span>
                </div>`;
            if (typeof lucide !== "undefined") refreshIcons();

            let months = [];
            try {
                const snap = await db.ref('archiveIndex').once('value');
                const val = snap.val() || {};
                months = Object.values(val);
            } catch (e) {
                months = [];
            }
            months.sort((a, b) => (b.monthKey || '').localeCompare(a.monthKey || ''));
            window._allArchivedMonths = months;
            renderArchivedMonthsList(months);
        }

        function renderArchivedMonthsList(months) {
            const container = document.getElementById('archivedMonthsList');
            if (!container) return;

            if (!months || months.length === 0) {
                container.innerHTML = `
                    <div class="text-center py-10 text-slate-400 font-bold flex flex-col items-center gap-3">
                        <i data-lucide="archive" class="w-10 h-10 text-slate-300"></i>
                        <span>لا توجد أشهر مؤرشفة حتى الآن</span>
                    </div>`;
                if (typeof lucide !== "undefined") refreshIcons();
                return;
            }

            container.innerHTML = months.map(m => {
                let archivedDate = '—';
                try {
                    archivedDate = new Date(m.archivedAt).toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
                } catch (e) { /* تجاهل */ }

                return `
                <div class="flex items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-4 hover:border-[#A88A45]/40 hover:shadow-sm transition-all">
                    <div class="flex items-center gap-3 min-w-0">
                        <div class="w-11 h-11 rounded-xl bg-amber-50 flex items-center justify-center shrink-0 border border-amber-100">
                            <i data-lucide="archive" class="w-5 h-5 text-[#A88A45]"></i>
                        </div>
                        <div class="min-w-0">
                            <div class="font-black text-[#6E1418] text-sm">${m.label || m.monthKey}</div>
                            <div class="text-xs text-slate-400 font-medium mt-0.5">${m.count || 0} حجز · أُرشف في ${archivedDate}</div>
                        </div>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                        <button onclick="viewArchivedMonth('${m.monthKey}')" class="p-2 text-slate-500 hover:text-[#6E1418] hover:bg-slate-100 rounded-xl transition-all" title="عرض التفاصيل">
                            <i data-lucide="eye" class="w-4 h-4"></i>
                        </button>
                        ${isArchiveAdmin() ? `
                        <button onclick="restoreArchivedMonth('${m.monthKey}')" class="p-2 text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 rounded-xl transition-all" title="استعادة إلى القائمة النشطة">
                            <i data-lucide="rotate-ccw" class="w-4 h-4"></i>
                        </button>
                        <button onclick="deleteArchivedMonthPermanently('${m.monthKey}')" class="p-2 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all" title="حذف نهائي">
                            <i data-lucide="trash-2" class="w-4 h-4"></i>
                        </button>
                        ` : ''}
                    </div>
                </div>`;
            }).join('');

            if (typeof lucide !== "undefined") refreshIcons();
        }

        async function viewArchivedMonth(monthKey) {
            const modal = document.getElementById('archiveDetailModal');
            modal.classList.remove('hidden');
            modal.dataset.monthKey = monthKey;
            document.getElementById('archiveDetailTitle').textContent = monthKeyLabel(monthKey) + ' (مؤرشف)';
            const restoreBtn = document.getElementById('archiveDetailRestoreBtn');
            if (restoreBtn) restoreBtn.style.display = isArchiveAdmin() ? '' : 'none';

            const cardsBox = document.getElementById('archiveDetailCards');
            cardsBox.innerHTML = `
                <div class="col-span-full text-center py-12 text-slate-400 font-bold">
                    <div class="flex flex-col items-center gap-3">
                        <i data-lucide="loader-2" class="w-8 h-8 text-slate-300 animate-spin"></i>
                        <span>جاري تحميل التفاصيل...</span>
                    </div>
                </div>`;
            if (typeof lucide !== "undefined") refreshIcons();

            let records = [];
            try {
                const snap = await db.ref('archive/' + monthKey).once('value');
                records = fbValToArray(snap.val());
            } catch (e) {
                records = [];
            }
            records.sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));
            window._archiveDetailNotes = {};
            if (isNotesAdmin()) {
                try {
                    const ns = await db.ref('adminNotesArchive/' + monthKey).once('value');
                    window._archiveDetailNotes = ns.val() || {};
                } catch (e) { /* مفيش ملاحظات أو القواعد لسه متنشرتش */ }
            }
            renderArchiveDetailTable(records);
        }

        function renderArchiveDetailTable(records) {
            const cardsBox = document.getElementById('archiveDetailCards');
            window._archiveDetailRecords = records || [];
            if (!records || records.length === 0) {
                cardsBox.innerHTML = `
                    <div class="col-span-full text-center py-16 text-slate-400 font-bold">
                        <div class="flex flex-col items-center gap-3">
                            <i data-lucide="inbox" class="w-12 h-12 text-slate-300"></i>
                            <span>لا توجد بيانات</span>
                        </div>
                    </div>`;
                if (typeof lucide !== "undefined") refreshIcons();
                return;
            }

            const fmtDate = d => d ? String(d).split('-').reverse().join('/') : '—';
            const waIcon = `<svg viewBox="0 0 24 24" class="w-4 h-4 fill-green-600"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0012.04 2m0 1.67a8.2 8.2 0 018.24 8.24c0 4.55-3.7 8.24-8.25 8.24a8.2 8.2 0 01-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.18 8.18 0 01-1.26-4.38c0-4.55 3.7-8.24 8.25-8.24m-4.53 4.72c-.16 0-.42.06-.64.31s-.85.83-.85 2.03.87 2.36.99 2.52c.12.16 1.7 2.6 4.13 3.64.58.25 1.03.4 1.38.51.58.19 1.11.16 1.53.1.47-.07 1.44-.59 1.64-1.16.2-.57.2-1.06.14-1.16-.06-.1-.22-.16-.47-.28s-1.44-.71-1.66-.79-.39-.12-.55.12c-.16.24-.63.79-.77.95-.14.16-.28.18-.53.06-.24-.12-1.02-.38-1.95-1.2-.72-.64-1.2-1.44-1.35-1.68-.14-.24-.02-.37.11-.5.11-.11.24-.28.36-.42.12-.14.16-.24.24-.4.08-.16.04-.3-.02-.42-.06-.12-.55-1.35-.76-1.84-.2-.48-.4-.42-.55-.42h-.47" /></svg>`;

            cardsBox.innerHTML = records.map((b, i) => {
                const hall = findHall(b.hallId);
                const hallName = hall ? hall.name : (b.hallName || '—');
                const dot = hall ? hall.dot : '#94a3b8';
                const dateTxt = fmtDate(b.startDate) + (b.endDate && b.endDate !== b.startDate ? ' ← ' + fmtDate(b.endDate) : '');
                const timeTxt = (b.startTime || '') + (b.endTime ? ' - ' + b.endTime : '');
                const phoneHtml = b.phone
                    ? `<div class="flex items-center gap-2 text-sm font-medium text-slate-600" style="direction:ltr; justify-content:flex-end;">
                           <span>${escapeHtml(b.phone)}</span>
                           <a href="${getWhatsAppLink(b.phone)}" target="_blank" rel="noopener" title="واتساب ${escapeHtml(b.phone)}" class="inline-flex items-center justify-center w-6 h-6 shrink-0 hover:opacity-70 transition-opacity">${waIcon}</a>
                       </div>`
                    : '';
                return `
                <div class="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 min-w-0" style="border-right:4px solid ${dot};">
                    <div class="flex items-start justify-between gap-2 mb-2">
                        <div class="font-black text-[#6E1418] text-base leading-snug break-words min-w-0">${escapeHtml(b.companyName) || '—'}</div>
                        <span class="shrink-0 text-[11px] font-black text-slate-400 bg-slate-100 rounded-lg px-2 py-0.5">${i + 1}</span>
                    </div>
                    <div class="flex flex-wrap items-center gap-2 mb-2">
                        <span class="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 bg-slate-50 border border-slate-100 rounded-lg px-2 py-1">
                            <span class="w-2 h-2 rounded-full" style="background:${dot}"></span>${escapeHtml(hallName)}
                        </span>
                        <span class="inline-flex items-center gap-1 text-xs font-bold text-slate-600 bg-slate-50 border border-slate-100 rounded-lg px-2 py-1">📅 ${dateTxt}</span>
                        ${timeTxt ? `<span class="inline-flex items-center gap-1 text-xs font-bold text-slate-600 bg-slate-50 border border-slate-100 rounded-lg px-2 py-1" style="direction:ltr;">🕒 ${escapeHtml(timeTxt)}</span>` : ''}
                    </div>
                    ${phoneHtml}
                    ${_empName(b) ? `<div class="text-xs font-bold text-slate-400 mt-1">الموظف: ${escapeHtml(_empName(b))}</div>` : ''}
                    ${b.notes ? `<div class="mt-2 text-sm text-slate-600 bg-amber-50/60 border border-amber-100/50 rounded-xl px-3 py-2 break-words whitespace-pre-wrap">${escapeHtml(b.notes)}</div>` : ''}
                    ${(() => {
                        if (!isNotesAdmin()) return '';
                        const an = (window._archiveDetailNotes || {})[bookingNoteKey(b)];
                        return (an && an.text) ? `<div class="mt-2 text-sm text-violet-900 bg-violet-50 border border-violet-200 rounded-xl px-3 py-2 break-words whitespace-pre-wrap"><div class="text-[11px] font-black text-violet-600 mb-0.5">🔒 ملاحظة خاصة — للأدمن فقط</div>${escapeHtml(an.text)}</div>` : '';
                    })()}
                </div>`;
            }).join('');

            if (typeof lucide !== "undefined") refreshIcons();
        }

        // طباعة حجوزات الشهر المؤرشف (جدول منسق A4 أفقي — نفس أسلوب طباعة الحجوزات القادمة)
        function printArchivedMonth() {
            const records = window._archiveDetailRecords || [];
            if (!records.length) { showToast('لا توجد حجوزات للطباعة', 'error'); return; }
            const monthKey = document.getElementById('archiveDetailModal').dataset.monthKey || '';
            const monthLabel = monthKeyLabel(monthKey);
            const fmtDate = d => d ? String(d).split('-').reverse().join('/') : '-';
            const printDate = new Date().toLocaleDateString('ar-EG', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

            const rows = records.map((b, i) => {
                const hall = findHall(b.hallId);
                const hallName = hall ? hall.name : (b.hallName || '-');
                const dateTxt = fmtDate(b.startDate) + (b.endDate && b.endDate !== b.startDate ? ' ← ' + fmtDate(b.endDate) : '');
                const timeTxt = (b.startTime && b.endTime) ? b.startTime + ' – ' + b.endTime : (b.startTime || 'يوم كامل');
                return `<tr>
                    <td class="num">${i + 1}</td>
                    <td class="company">${escapeHtml(b.companyName) || '-'}</td>
                    <td class="phone">${escapeHtml(b.phone) || '—'}</td>
                    <td class="hall">${escapeHtml(hallName)}</td>
                    <td class="date">${dateTxt}</td>
                    <td class="time">${escapeHtml(timeTxt)}</td>
                    <td class="notes">${escapeHtml(b.notes) || '—'}</td>
                </tr>`;
            }).join('');

            const printHtml = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<title>حجوزات ${monthLabel} (مؤرشف) – رستا بورسعيد</title>
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Arabic:wght@400;600;700;900&display=swap" rel="stylesheet">
<style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: 'Noto Sans Arabic', sans-serif; background: #fff; color: #1e293b; direction: rtl; padding: 24px 28px; font-size: 13px; }
    .page-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 20px; padding-bottom: 16px; border-bottom: 3px solid #6E1418; }
    .logo-area { display: flex; align-items: center; gap: 12px; }
    .logo-box { width: 48px; height: 48px; background: linear-gradient(135deg, #6E1418, #8a1c22); border-radius: 12px; display: flex; align-items: center; justify-content: center; color: white; font-size: 22px; font-weight: 900; }
    .hotel-name { font-size: 20px; font-weight: 900; color: #6E1418; }
    .hotel-sub { font-size: 12px; color: #94a3b8; font-weight: 600; margin-top: 2px; }
    .meta-area { text-align: left; }
    .print-date-label { font-size: 11px; color: #94a3b8; font-weight: 600; }
    .print-date-val { font-size: 13px; font-weight: 700; color: #475569; margin-top: 2px; }
    .count-badge { display: inline-block; background: #6E1418; color: white; padding: 5px 16px; border-radius: 20px; font-size: 12px; font-weight: 800; margin-top: 6px; }
    .section-title { font-size: 15px; font-weight: 900; color: #334155; margin-bottom: 12px; display: flex; align-items: center; gap: 8px; }
    .section-title::before { content: ''; display: inline-block; width: 4px; height: 18px; background: #A88A45; border-radius: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    thead { background: #6E1418; color: white; display: table-header-group; }
    thead th { padding: 10px 8px; font-weight: 800; font-size: 11.5px; text-align: right; white-space: nowrap; }
    thead th:first-child { border-radius: 0 8px 8px 0; text-align: center; }
    thead th:last-child { border-radius: 8px 0 0 8px; }
    tbody tr { border-bottom: 1px solid #f1f5f9; page-break-inside: avoid; break-inside: avoid; }
    tbody tr:nth-child(even) { background: #fafafa; }
    tbody td { padding: 9px 8px; vertical-align: top; }
    td.num { font-weight: 700; color: #94a3b8; text-align: center; width: 36px; }
    td.company { font-weight: 900; color: #6E1418; min-width: 120px; }
    td.phone { font-family: monospace; color: #475569; white-space: nowrap; direction: ltr; text-align: right; font-size: 12px; }
    td.hall { font-weight: 700; color: #475569; white-space: nowrap; }
    td.date, td.time { font-family: monospace; color: #334155; white-space: nowrap; font-size: 12px; }
    td.emp { color: #64748b; font-size: 12px; }
    td.notes { color: #334155; font-size: 14px; font-weight: 700; line-height: 1.4; max-width: 260px; word-break: break-word; }
    .footer { margin-top: 20px; padding-top: 12px; border-top: 1px solid #e2e8f0; display: flex; justify-content: space-between; font-size: 10.5px; color: #94a3b8; font-weight: 600; }
    @media print {
        body { padding: 0; }
        @page { size: A4 landscape; margin: 12mm 14mm; }
        thead, .count-badge, .logo-box { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
</style>
</head>
<body>
<div class="page-header">
    <div class="logo-area">
        <div class="logo-box">R</div>
        <div>
            <div class="hotel-name">رستا بورسعيد</div>
            <div class="hotel-sub">Resta Port Said Hotel</div>
        </div>
    </div>
    <div class="meta-area">
        <div class="print-date-label">تاريخ الطباعة</div>
        <div class="print-date-val">${printDate}</div>
        <div class="count-badge">${records.length} حجز</div>
    </div>
</div>
<div class="section-title">حجوزات شهر ${monthLabel} (أرشيف)</div>
<table>
    <thead>
        <tr>
            <th>#</th><th>الشركة / الجهة</th><th>الهاتف</th><th>القاعة</th><th>التاريخ</th><th>الوقت</th><th>ملاحظات</th>
        </tr>
    </thead>
    <tbody>${rows}</tbody>
</table>
<div class="footer">
    <span>نظام إدارة حجوزات رستا – Resta Events Booking System</span>
    <span>${printDate}</span>
</div>
<script>
    window.onload = function() { setTimeout(function() { window.print(); }, 600); };
<\/script>
</body>
</html>`;

            const win = window.open('', '_blank', 'width=1050,height=750,scrollbars=yes');
            if (!win) {
                showToast('يرجى السماح بفتح النوافذ المنبثقة في المتصفح', 'error');
                return;
            }
            win.document.write(printHtml);
            win.document.close();
        }

        async function restoreArchivedMonth(monthKey) {
            if (!isArchiveAdmin()) return;
            if (!monthKey) return;
            const label = monthKeyLabel(monthKey);
            if (!confirm(`سيتم استعادة جميع حجوزات شهر ${label} إلى القائمة النشطة وحذفها من الأرشيف.\n\nهل تريد المتابعة؟`)) return;

            showSync(`جاري استعادة شهر ${label} ...`);
            try {
                const snap = await db.ref('archive/' + monthKey).once('value');
                const records = fbValToArray(snap.val());
                if (records.length === 0) { showSync("لا توجد بيانات لاستعادتها", true); return; }

                // نعلّمها كـ"معدَّلة محليًا" (_isDirty) وإلا فمنطق المزامنة هيتجاهلها
                // ويعتبر نسخة السحابة الحالية (اللي ملهاش هذه الحجوزات) هي الصح
                const existingIds = new Set(state.bookings.map(b => String(b.id)));
                records.forEach(r => { if (!existingIds.has(String(r.id))) state.bookings.push({ ...r, _isDirty: true }); });

                // رجّع ملاحظات الأدمن الخاصة بالشهر ده (من عقدة الأرشيف الخاصة) للنشطة
                let _notesRestored = true;
                try {
                    const nSnap = await db.ref('adminNotesArchive/' + monthKey).once('value');
                    const archNotes = nSnap.val() || {};
                    const nw = [];
                    Object.keys(archNotes).forEach(k => { if (!ADMIN_NOTES[k]) { nw.push(db.ref('adminNotes/' + k).set(archNotes[k])); ADMIN_NOTES[k] = archNotes[k]; } });
                    await Promise.all(nw);
                } catch (e) { _notesRestored = false; console.warn('restore adminNotes failed:', e); }

                await Promise.all([
                    db.ref('archive/' + monthKey).remove(),
                    db.ref('archiveIndex/' + monthKey).remove(),
                    _notesRestored ? db.ref('adminNotesArchive/' + monthKey).remove() : Promise.resolve()
                ]);
                _writeArchiveEvent('restore', monthKey, label, records.length);

                saveLocal();
                showToast(`تمت استعادة ${records.length} حجز من شهر ${label} ✓`, 'success');
                document.getElementById('archiveDetailModal').classList.add('hidden');
                populateArchivableMonthsSelect();
                await loadArchiveIndex();
                render();
            } catch (e) {
                console.error(e);
                showSync("فشلت الاستعادة: " + e.message, true);
            } finally {
                setTimeout(() => { const s = document.getElementById('sync-status'); if (s) s.style.display = 'none'; }, 3000);
            }
        }

        async function deleteArchivedMonthPermanently(monthKey) {
            if (!isArchiveAdmin()) return;
            const label = monthKeyLabel(monthKey);
            if (!confirm(`تحذير: سيتم حذف جميع حجوزات شهر ${label} نهائياً من الأرشيف ولن يمكن التراجع عن ذلك.\n\nهل أنت متأكد؟`)) return;
            if (!confirm(`تأكيد أخير: سيتم فقدان بيانات شهر ${label} نهائياً. هل تريد المتابعة؟`)) return;

            try {
                await Promise.all([
                    db.ref('archive/' + monthKey).remove(),
                    db.ref('archiveIndex/' + monthKey).remove(),
                    db.ref('adminNotesArchive/' + monthKey).remove()
                ]);
                showToast(`تم حذف أرشيف شهر ${label} نهائياً`, 'success');
                await loadArchiveIndex();
            } catch (e) {
                console.error(e);
                showToast("فشل الحذف: " + e.message, 'error');
            }
        }

        // ─── Print Upcoming Bookings ───────────────────────────────────────
        function printUpcomingBookings() {
            const today = new Date().toISOString().split('T')[0];
            const upcoming = [...state.bookings]
                .filter(b => b.startDate >= today)
                .sort((a, b) => {
                    if (a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate);
                    return (a.startTime || '').localeCompare(b.startTime || '');
                });

            if (upcoming.length === 0) {
                showToast('لا توجد حجوزات قادمة للطباعة', 'error');
                return;
            }

            // Deduplicate by groupId — show each booking group once
            const seen = new Set();
            const uniqueUpcoming = upcoming.filter(b => {
                const key = b.groupId || b.id.toString().split('_d')[0];
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });

            const printDate = new Date().toLocaleDateString('ar-EG', {
                weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
            });

            const fmtDate = d => d ? d.split('-').reverse().join('/') : '-';

            const rows = uniqueUpcoming.map((b, i) => {
                const hall = findHall(b.hallId) || { name: b.hallId || 'غير معروف' };

                // Determine actual range from group
                let startDate = b.startDate, endDate = b.endDate || b.startDate;
                if (b.originalRange && b.originalRange.includes(' to ')) {
                    const p = b.originalRange.split(' to ');
                    startDate = p[0]; endDate = p[1];
                } else {
                    const gKey = b.groupId || b.id.toString().split('_d')[0];
                    const groupDays = state.bookings
                        .filter(x => (x.groupId === gKey) || (x.id === gKey))
                        .map(x => x.startDate).sort();
                    if (groupDays.length > 0) {
                        startDate = groupDays[0];
                        endDate   = groupDays[groupDays.length - 1];
                    }
                }

                const dateDisplay = startDate !== endDate
                    ? fmtDate(startDate) + ' ← ' + fmtDate(endDate)
                    : fmtDate(startDate);

                const timeDisplay = (b.startTime && b.endTime)
                    ? b.startTime + ' – ' + b.endTime
                    : (b.startTime || 'يوم كامل');

                const notesDisplay = (b.notes || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                const employeeDisplay = _empName(b) || '-';

                return `
                    <tr>
                        <td class="num">${i + 1}</td>
                        <td class="company">${b.companyName || '-'}</td>
                        <td class="hall">${hall.name}</td>
                        <td class="date">${dateDisplay}</td>
                        <td class="time">${timeDisplay}</td>
                        <td class="notes">${notesDisplay || '—'}</td>
                    </tr>
                `;
            }).join('');

            const printHtml = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<title>الحجوزات القادمة – رستا بورسعيد</title>
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Arabic:wght@400;600;700;900&display=swap" rel="stylesheet">
<style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
        font-family: 'Noto Sans Arabic', sans-serif;
        background: #ffffff;
        color: #1e293b;
        direction: rtl;
        padding: 24px 28px;
        font-size: 13px;
    }
    .page-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 20px;
        padding-bottom: 16px;
        border-bottom: 3px solid #6E1418;
    }
    .logo-area { display: flex; align-items: center; gap: 12px; }
    .logo-box {
        width: 48px; height: 48px;
        background: linear-gradient(135deg, #6E1418, #8a1c22);
        border-radius: 12px;
        display: flex; align-items: center; justify-content: center;
        color: white; font-size: 22px; font-weight: 900;
    }
    .hotel-name { font-size: 20px; font-weight: 900; color: #6E1418; }
    .hotel-sub { font-size: 12px; color: #94a3b8; font-weight: 600; margin-top: 2px; }
    .meta-area { text-align: left; }
    .print-date-label { font-size: 11px; color: #94a3b8; font-weight: 600; }
    .print-date-val { font-size: 13px; font-weight: 700; color: #475569; margin-top: 2px; }
    .count-badge {
        display: inline-block;
        background: #6E1418; color: white;
        padding: 5px 16px; border-radius: 20px;
        font-size: 12px; font-weight: 800;
        margin-top: 6px;
    }
    .section-title {
        font-size: 15px; font-weight: 900;
        color: #334155;
        margin-bottom: 12px;
        display: flex; align-items: center; gap: 8px;
    }
    .section-title::before {
        content: '';
        display: inline-block;
        width: 4px; height: 18px;
        background: #A88A45;
        border-radius: 4px;
    }
    table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12.5px;
    }
    thead { background: #6E1418; color: white; }
    thead th {
        padding: 10px 8px;
        font-weight: 800;
        font-size: 11.5px;
        text-align: right;
        letter-spacing: 0.3px;
        white-space: nowrap;
    }
    thead th:first-child { border-radius: 0 8px 8px 0; text-align: center; }
    thead th:last-child  { border-radius: 8px 0 0 8px; }
    tbody tr { border-bottom: 1px solid #f1f5f9; }
    tbody tr:nth-child(even) { background: #fafafa; }
    tbody tr:hover { background: #fff8f0; }
    tbody td { padding: 9px 8px; vertical-align: top; }
    td.num { font-weight: 700; color: #94a3b8; text-align: center; width: 36px; }
    td.company { font-weight: 900; color: #6E1418; min-width: 120px; }
    td.hall { font-weight: 700; color: #475569; white-space: nowrap; }
    td.date { font-family: monospace; color: #334155; white-space: nowrap; font-size: 12px; }
    td.time { font-family: monospace; color: #475569; white-space: nowrap; font-size: 12px; }
    td.emp  { color: #64748b; font-size: 12px; }
    td.notes { color: #334155; font-size: 14px; font-weight: 700; line-height: 1.4; max-width: 260px; word-break: break-word; }
    .footer {
        margin-top: 20px;
        padding-top: 12px;
        border-top: 1px solid #e2e8f0;
        display: flex;
        justify-content: space-between;
        font-size: 10.5px;
        color: #94a3b8;
        font-weight: 600;
    }
    @media print {
        body { padding: 0; }
        @page { size: A4 landscape; margin: 12mm 14mm; }
        thead { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .count-badge { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
</style>
</head>
<body>
<div class="page-header">
    <div class="logo-area">
        <div class="logo-box">R</div>
        <div>
            <div class="hotel-name">رستا بورسعيد</div>
            <div class="hotel-sub">Resta Port Said Hotel</div>
        </div>
    </div>
    <div class="meta-area">
        <div class="print-date-label">تاريخ الطباعة</div>
        <div class="print-date-val">${printDate}</div>
        <div class="count-badge">${uniqueUpcoming.length} حجز قادم</div>
    </div>
</div>
<div class="section-title">قائمة الحجوزات القادمة</div>
<table>
    <thead>
        <tr>
            <th>#</th>
            <th>الشركة / الجهة</th>
            <th>القاعة</th>
            <th>التاريخ</th>
            <th>الوقت</th>
            <th>ملاحظات</th>
        </tr>
    </thead>
    <tbody>${rows}</tbody>
</table>
<div class="footer">
    <span>نظام إدارة حجوزات رستا – Resta Events Booking System</span>
    <span>${printDate}</span>
</div>
<script>
    window.onload = function() {
        setTimeout(function() { window.print(); }, 600);
    };
<\/script>
</body>
</html>`;

            const win = window.open('', '_blank', 'width=1050,height=750,scrollbars=yes');
            if (!win) {
                showToast('يرجى السماح بفتح النوافذ المنبثقة في المتصفح', 'error');
                return;
            }
            win.document.write(printHtml);
            win.document.close();
        }

        // ─── Backup & Restore ──────────────────────────────────────────────────

        // --- تصدير نسخة احتياطية كاملة ---
        async function exportBackup() {
            showSync('جاري تجهيز النسخة الاحتياطية...');
            try {
                // نجلب أحدث بيانات من Firebase مباشرة
                const snapshot = await fetchCloudSnapshot();
                const backup = {
                    _backupMeta: {
                        exportedAt: new Date().toISOString(),
                        exportedBy: state.currentUserEmail,
                        version: '1.0',
                        app: 'Resta Events Booking System'
                    },
                    bookings: snapshot.bookings || [],
                    logs: snapshot.logs || [],
                    updatedAt: snapshot.updatedAt || null
                };

                const json = JSON.stringify(backup, null, 2);
                const dateStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
                const fileName = `resta-backup-${dateStr}.json`;

                // Blob + رابط تحميل مباشر (يعمل على جميع الأجهزة والمتصفحات وتطبيقات الأندرويد)
                let downloaded = false;
                try {
                    const blob = new Blob([json], { type: 'application/json' });
                    const url  = URL.createObjectURL(blob);
                    const a    = document.createElement('a');
                    a.href     = url;
                    a.download = fileName;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    setTimeout(() => URL.revokeObjectURL(url), 3000);
                    downloaded = true;
                } catch (_) {}

                // إذا فشل Blob (نادراً) — نعرض نافذة نسخ يدوي
                if (!downloaded) {
                    showBackupCopyModal(json, fileName);
                    return;
                }

                showToast(
                    `✅ تم تصدير النسخة الاحتياطية (${backup.bookings.length} حجز، ${backup.logs.length} سجل)`,
                    'success'
                );
            } catch (err) {
                console.error('Backup export error:', err);
                showToast('حدث خطأ أثناء تصدير النسخة الاحتياطية: ' + err.message, 'error');
            }
        }

        // --- تصدير نسخة احتياطية كاملة (تشمل الحجوزات النشطة + كل الأشهر المؤرشفة) ---
        // ─── تذكير النسخة الاحتياطية (للأدمن فقط) ───
        // التاريخ والمدة محفوظين على الجهاز نفسه. التذكير بيظهر لما التطبيق يتفتح وتعدّي المدة من آخر "تصدير نسخة كاملة".
        const BK_LAST_KEY = 'hotel_backup_last', BK_DAYS_KEY = 'hotel_backup_days', BK_SNOOZE_KEY = 'hotel_backup_snooze';
        let _bkShownThisSession = false;
        function _bkGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
        function _bkSet(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) {} }
        function _bkDays() { const v = _bkGet(BK_DAYS_KEY); return v === null ? 7 : (Number(v) || 0); } // 0 = التذكير متوقف
        function _markBackupDone() {
            _bkSet(BK_LAST_KEY, Date.now()); _bkSet(BK_SNOOZE_KEY, 0);
            const m = document.getElementById('backupReminderModal'); if (m) m.remove();
        }
        function _backupReminderExport() {
            const m = document.getElementById('backupReminderModal'); if (m) m.remove();
            exportFullBackup();
        }
        function _backupReminderLater() {
            _bkSet(BK_SNOOZE_KEY, Date.now() + 24 * 3600 * 1000);
            const m = document.getElementById('backupReminderModal'); if (m) m.remove();
        }
        function _backupReminderClose() {
            const m = document.getElementById('backupReminderModal'); if (m) m.remove();
        }
        function _maybeBackupReminder(force) {
            if (!state.isLoggedIn || state.currentUserEmail !== ADMIN_EMAIL) return;
            if (document.getElementById('backupReminderModal')) return;
            if (!force) {
                const days = _bkDays();
                if (!days || _bkShownThisSession) return;
                if (Date.now() < (Number(_bkGet(BK_SNOOZE_KEY)) || 0)) return;
                const last0 = Number(_bkGet(BK_LAST_KEY)) || 0;
                if (last0 && (Date.now() - last0) < days * 864e5) return;
            }
            _bkShownThisSession = true;
            const last = Number(_bkGet(BK_LAST_KEY)) || 0;
            const ago = last ? Math.floor((Date.now() - last) / 864e5) : null;
            const msg = last
                ? (ago === 0 ? 'آخر نسخة كاملة من هذا الجهاز كانت النهارده.' : 'آخر نسخة كاملة من هذا الجهاز كانت من ' + ago + ' يوم.')
                : 'لم تعمل نسخة كاملة من هذا الجهاز من قبل.';
            const cur = _bkDays();
            const opts = [[1, 'كل يوم'], [3, 'كل 3 أيام'], [7, 'كل أسبوع'], [14, 'كل أسبوعين'], [30, 'كل شهر'], [0, 'إيقاف التذكير']]
                .map(o => '<option value="' + o[0] + '"' + (o[0] === cur ? ' selected' : '') + '>' + o[1] + '</option>').join('');
            const modal = document.createElement('div');
            modal.id = 'backupReminderModal';
            modal.className = 'fixed inset-0 z-[300] flex items-center justify-center modal-backdrop p-4';
            modal.innerHTML = `
                <div class="bg-white rounded-[2rem] w-full max-w-sm shadow-2xl overflow-hidden animate-fade-in border border-slate-100">
                    <div class="px-6 py-4 bg-gradient-to-l from-indigo-700 to-indigo-900 text-white flex items-center justify-between">
                        <div class="flex items-center gap-3">
                            <i data-lucide="database-backup" class="w-6 h-6 text-indigo-200"></i>
                            <h3 class="font-black text-lg">تذكير النسخة الاحتياطية</h3>
                        </div>
                        <button onclick="_backupReminderClose()" class="w-9 h-9 flex items-center justify-center bg-white/10 rounded-full hover:bg-white/20 transition-all">
                            <i data-lucide="x" class="w-4 h-4"></i>
                        </button>
                    </div>
                    <div class="p-5 space-y-4">
                        <p class="text-sm text-slate-700 font-bold leading-relaxed">${msg}<br>تحب تعمل نسخة كاملة دلوقتي (الحجوزات والأرشيف والملاحظات) وتحفظها على الجهاز؟</p>
                        <div class="flex items-center gap-2 text-sm text-slate-600 font-bold">
                            <span class="shrink-0">تذكيري:</span>
                            <select onchange="_bkSet(BK_DAYS_KEY, this.value)" class="flex-1 min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none">${opts}</select>
                        </div>
                        <div class="flex gap-2">
                            <button onclick="_backupReminderExport()" class="flex-1 py-3 font-black text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-all">تصدير الآن</button>
                            <button onclick="_backupReminderLater()" class="flex-1 py-3 font-black text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-all">ذكّرني بعدين</button>
                        </div>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);
            if (typeof lucide !== 'undefined') refreshIcons('backupReminderModal');
        }
        // أول فحص بعد الفتح بثواني، وبعدها كل 10 دقايق (لو الأدمن سايب التطبيق مفتوح)
        setTimeout(function () { _maybeBackupReminder(false); }, 8000);
        setInterval(function () { _maybeBackupReminder(false); }, 10 * 60 * 1000);

        async function exportFullBackup() {
            showSync('جاري تجهيز النسخة الاحتياطية الكاملة (شاملة الأرشيف)...');
            try {
                // نجلب أحدث بيانات من Firebase مباشرة
                const snapshot = await fetchCloudSnapshot();

                // نجلب فهرس الأشهر المؤرشفة، ثم كل شهر مؤرشف بالتفصيل
                const archiveIndexSnap = await db.ref('archiveIndex').once('value');
                const archiveIndexVal = archiveIndexSnap.val() || {};
                const monthKeys = Object.keys(archiveIndexVal);

                const archiveData = {};
                if (monthKeys.length) {
                    const archiveSnaps = await Promise.all(
                        monthKeys.map(mk => db.ref('archive/' + mk).once('value'))
                    );
                    monthKeys.forEach((mk, i) => {
                        archiveData[mk] = fbValToArray(archiveSnaps[i].val());
                    });
                }

                // ملاحظات الأدمن الخاصة (النشطة + الخاصة بالأرشيف) تدخل النسخة الكاملة
                let _adminNotesData, _adminNotesArchiveData;
                if (isNotesAdmin()) {
                    try {
                        const [_a, _b] = await Promise.all([db.ref('adminNotes').once('value'), db.ref('adminNotesArchive').once('value')]);
                        _adminNotesData = _a.val() || {};
                        _adminNotesArchiveData = _b.val() || {};
                    } catch (e) { console.warn('backup adminNotes failed:', e); }
                }

                const backup = {
                    _backupMeta: {
                        exportedAt: new Date().toISOString(),
                        exportedBy: state.currentUserEmail,
                        version: '1.0',
                        app: 'Resta Events Booking System',
                        type: 'full'
                    },
                    bookings: snapshot.bookings || [],
                    logs: snapshot.logs || [],
                    updatedAt: snapshot.updatedAt || null,
                    archive: archiveData,
                    archiveIndex: archiveIndexVal,
                    adminNotes: _adminNotesData,
                    adminNotesArchive: _adminNotesArchiveData
                };

                const json = JSON.stringify(backup, null, 2);
                const dateStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
                const fileName = `resta-backup-full-${dateStr}.json`;

                // Blob + رابط تحميل مباشر (يعمل على جميع الأجهزة والمتصفحات وتطبيقات الأندرويد)
                let downloaded = false;
                try {
                    const blob = new Blob([json], { type: 'application/json' });
                    const url  = URL.createObjectURL(blob);
                    const a    = document.createElement('a');
                    a.href     = url;
                    a.download = fileName;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    setTimeout(() => URL.revokeObjectURL(url), 3000);
                    downloaded = true;
                } catch (_) {}

                _markBackupDone(); // تسجيل تاريخ آخر نسخة كاملة (لتذكير النسخة الاحتياطية)

                // إذا فشل Blob (نادراً) — نعرض نافذة نسخ يدوي
                if (!downloaded) {
                    showBackupCopyModal(json, fileName);
                    return;
                }

                const archivedBookingsCount = Object.values(archiveData).reduce((sum, arr) => sum + arr.length, 0);
                showToast(
                    `✅ تم تصدير النسخة الكاملة (${backup.bookings.length} حجز نشط، ${monthKeys.length} شهر مؤرشف بإجمالي ${archivedBookingsCount} حجز مؤرشف)`,
                    'success'
                );
            } catch (err) {
                console.error('Full backup export error:', err);
                showToast('حدث خطأ أثناء تصدير النسخة الاحتياطية الكاملة: ' + err.message, 'error');
            }
        }

        // نافذة احتياطية: نسخ JSON يدوياً لو الموبايل حجب كل الطرق
        function showBackupCopyModal(json, fileName) {
            const existing = document.getElementById('backupCopyModal');
            if (existing) existing.remove();

            const modal = document.createElement('div');
            modal.id = 'backupCopyModal';
            modal.className = 'fixed inset-0 z-[300] flex items-center justify-center modal-backdrop p-4';
            modal.innerHTML = `
                <div class="bg-white rounded-[2rem] w-full max-w-lg shadow-2xl overflow-hidden animate-fade-in border border-slate-100">
                    <div class="px-6 py-4 bg-gradient-to-l from-indigo-700 to-indigo-900 text-white flex items-center justify-between">
                        <div class="flex items-center gap-3">
                            <i data-lucide="hard-drive-download" class="w-6 h-6 text-indigo-200"></i>
                            <h3 class="font-black text-lg">النسخة الاحتياطية جاهزة</h3>
                        </div>
                        <button onclick="document.getElementById('backupCopyModal').remove()" class="w-9 h-9 flex items-center justify-center bg-white/10 rounded-full hover:bg-white/20 transition-all">
                            <i data-lucide="x" class="w-4 h-4"></i>
                        </button>
                    </div>
                    <div class="p-5 space-y-4">
                        <p class="text-sm text-slate-600 font-medium bg-amber-50 border border-amber-200 rounded-xl p-3">
                            📱 متصفحك على الموبايل لا يدعم التحميل التلقائي. انسخ النص أدناه واحفظه في ملف باسم <strong>${fileName}</strong>
                        </p>
                        <textarea readonly rows="8" class="w-full text-xs font-mono border border-slate-200 rounded-xl p-3 bg-slate-50 outline-none resize-none dir-ltr text-left" id="backupJsonText">${json.replace(/</g,'&lt;').replace(/>/g,'&gt;')}</textarea>
                        <button onclick="
                            const t = document.getElementById('backupJsonText');
                            t.select(); t.setSelectionRange(0,99999);
                            navigator.clipboard ? navigator.clipboard.writeText(t.value).then(()=>showToast('تم النسخ ✅','success')) : document.execCommand('copy');
                        " class="w-full py-3 font-black text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-all flex items-center justify-center gap-2">
                            <i data-lucide="copy" class="w-5 h-5"></i>
                            نسخ النص كاملاً
                        </button>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);
            if (typeof lucide !== 'undefined') refreshIcons();
        }

        // --- فتح منتقي الملفات لاستيراد النسخة الاحتياطية ---
        function triggerImportBackup() {
            const input = document.getElementById('backupFileInput');
            if (input) input.click();
        }

        // --- معالجة ملف النسخة الاحتياطية المختار ---
        function handleBackupFileSelected(event) {
            const file = event.target.files && event.target.files[0];
            // إعادة تعيين الـ input حتى لو اختار نفس الملف مرة أخرى
            event.target.value = '';

            if (!file) return;

            if (!file.name.endsWith('.json')) {
                showToast('يرجى اختيار ملف JSON صالح.', 'error');
                return;
            }

            const reader = new FileReader();
            reader.onload = function (e) {
                let parsed;
                try {
                    parsed = JSON.parse(e.target.result);
                } catch (_) {
                    showToast('الملف المختار ليس بصيغة JSON صحيحة.', 'error');
                    return;
                }

                // تحقق بسيط من بنية الملف
                if (!parsed.bookings && !parsed.logs) {
                    showToast('هذا الملف لا يبدو نسخة احتياطية صالحة من النظام.', 'error');
                    return;
                }

                // عرض modal التأكيد ووصل callback التنفيذ
                const modal = document.getElementById('restoreConfirmModal');
                const confirmBtn = document.getElementById('restoreConfirmBtn');

                // إزالة listener قديم إن وجد
                const newBtn = confirmBtn.cloneNode(true);
                confirmBtn.parentNode.replaceChild(newBtn, confirmBtn);

                newBtn.addEventListener('click', async function() {
                    modal.classList.add('hidden');
                    await performRestore(parsed);
                });

                modal.classList.remove('hidden');
                if (typeof lucide !== 'undefined') refreshIcons();
            };
            reader.readAsText(file);
        }

        // --- تنفيذ الاستعادة الفعلية ---
        async function performRestore(backup) {
            showSync('جاري استعادة النسخة الاحتياطية...');
            try {
                const restoredBookings     = backup.bookings     || [];
                const restoredLogs         = backup.logs         || [];
                // موجودة فقط في نسخة احتياطية "كاملة" (تصدير شامل الأرشيف) — غير موجودة في النسخة العادية
                const restoredArchive      = backup.archive      || null;
                const restoredArchiveIndex = backup.archiveIndex || null;
                const hasArchiveData = !!(restoredArchive && Object.keys(restoredArchive).length);

                // استبدال كامل في Firebase
                const restoreWrites = [
                    db.ref('bookings').set(restoredBookings.length ? restoredBookings : null),
                    db.ref('logs').set(restoredLogs.length ? restoredLogs : null),
                    db.ref('meta/updatedAt').set(new Date().toISOString())
                ];
                // لو الملف المستورد نسخة كاملة تحتوي أرشيفاً، نستعيد الأرشيف أيضاً بنفس منطق الاستبدال الكامل.
                // لو الملف نسخة عادية (بدون أرشيف) لا نلمس عقدتي archive/archiveIndex إطلاقاً فتبقى كما هي.
                if (hasArchiveData) {
                    restoreWrites.push(db.ref('archive').set(restoredArchive));
                    restoreWrites.push(db.ref('archiveIndex').set(restoredArchiveIndex || null));
                }

                // ملاحظات الأدمن الخاصة: بتتستعاد بس لو الملف فيه ومن حساب الأدمن
                if (isNotesAdmin() && backup.adminNotes !== undefined) {
                    const _n = backup.adminNotes || {};
                    restoreWrites.push(db.ref('adminNotes').set(Object.keys(_n).length ? _n : null));
                }
                if (isNotesAdmin() && hasArchiveData && backup.adminNotesArchive !== undefined) {
                    const _na = backup.adminNotesArchive || {};
                    restoreWrites.push(db.ref('adminNotesArchive').set(Object.keys(_na).length ? _na : null));
                }

                await Promise.all(restoreWrites);
                _lastKnownUpdatedAt = null; // أجبر الاستماع اللحظي على إعادة التحميل

                // تحديث state المحلية
                state.bookings = restoredBookings;
                state.activityLogs = restoredLogs;
                state._opsVersion++;
                saveLocal();

                // إضافة سجل عملية الاستعادة
                state.activityLogs.unshift({
                    type:         'استعادة نسخة احتياطية',
                    company:      'النظام',
                    hallName:     '',
                    user:         state.currentUserEmail,
                    date:         new Date().toLocaleDateString('ar-EG'),
                    time:         new Date().toLocaleTimeString('ar-EG'),
                    isoTimestamp: new Date().toISOString()
                });
                await syncToCloud(true);

                render();
                showToast(
                    hasArchiveData
                        ? `✅ تمت استعادة النسخة الاحتياطية الكاملة بنجاح! (${restoredBookings.length} حجز نشط + أرشيف ${Object.keys(restoredArchive).length} شهر)`
                        : `✅ تمت استعادة النسخة الاحتياطية بنجاح! (${restoredBookings.length} حجز)`,
                    'success'
                );
            } catch (err) {
                console.error('Restore error:', err);
                showToast('حدث خطأ أثناء الاستعادة: ' + err.message, 'error');
            }
        }


        // ─── زر Back في الموبايل: يقفل الشاشة المنبثقة المفتوحة بدل الخروج من التطبيق ───
        // كل شاشة تتفتح بتضيف خطوة في سجل المتصفح، وزر الرجوع بيقفل آخر شاشة اتفتحت.
        // مفيش تعديل مطلوب على دوال الفتح/القفل الموجودة — بنراقب ظهور/اختفاء الشاشات تلقائيًا.
        (function setupBackButtonForModals() {
            if (!window.history || !history.pushState || window.__restaBackSetup) return;
            window.__restaBackSetup = true;

            const SEL = '.modal-backdrop, #imageLightbox';
            const IGNORE = ['loginModal', 'biometricLockScreen'];
            const CLOSERS = {
                detailsModal: 'closeDetailsModalAnimated',
                copyBookingModal: 'closeCopyBookingModal',
                printRangeModal: 'closePrintRangeModal',
                deleteConfirmModal: 'closeDeleteConfirmModal',
                imageLightbox: 'closeImageLightbox',
                tempEditorOverlay: 'closeTempEditor',
                tempHoldOverlay: 'closeTempModal'
            };
            const stack = [];           // الشاشات المفتوحة بترتيب فتحها
            const closing = new Set();  // شاشات بنقفلها بسبب زر الرجوع
            const dyn = new Set();      // شاشات بتتعمل بالجافاسكريبت (تأكيد النقل، البصمة...)
            const watched = new WeakSet();
            let depth = 0;              // عدد الخطوات اللي ضفناها في سجل المتصفح
            let busy = false;           // history.go() برمجي شغال

            const isOpen = el => el.isConnected && !el.classList.contains('hidden') && getComputedStyle(el).display !== 'none';
            const candidates = () => Array.from(new Set([...document.querySelectorAll(SEL), ...dyn])).filter(el => !IGNORE.includes(el.id));

            function watch(el) {
                if (watched.has(el)) return;
                watched.add(el);
                new MutationObserver(sync).observe(el, { attributes: true, attributeFilter: ['class', 'style'] });
            }

            function reconcile() {
                if (busy) return;
                try {
                    if (depth > stack.length) {
                        const n = depth - stack.length;
                        depth -= n;
                        busy = true;
                        history.go(-n);
                        setTimeout(() => { if (busy) { busy = false; reconcile(); } }, 700); // أمان لو popstate ما اتطلقش
                        return;
                    }
                    while (depth < stack.length) history.pushState({ restaModal: ++depth }, '');
                } catch (e) { /* بعض البيئات (WebView/iframe) بتمنع history */ }
            }

            function sync() {
                for (let i = stack.length - 1; i >= 0; i--) if (!isOpen(stack[i])) stack.splice(i, 1);
                closing.forEach(el => { if (!isOpen(el)) closing.delete(el); });
                candidates().forEach(el => {
                    watch(el);
                    if (isOpen(el) && !stack.includes(el) && !closing.has(el)) stack.push(el);
                });
                reconcile();
            }

            function tryClose(el) {
                closing.add(el);
                const fn = window[CLOSERS[el.id]];
                if (typeof fn === 'function') fn();
                else {
                    const x = el.querySelector('[data-lucide="x"], .lucide-x');
                    const btn = x && x.closest('button');
                    if (btn) btn.click();
                    else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                }
                // لو الشاشة لسه مفتوحة بعد لحظة نقفلها بالقوة
                setTimeout(() => {
                    if (isOpen(el)) { if (dyn.has(el)) el.remove(); else el.classList.add('hidden'); }
                    sync();
                }, 450);
            }

            function closeTop() {
                const el = stack[stack.length - 1];
                if (!el) return;
                // داخل تفاصيل حجز من قائمة اليوم؟ ارجع للقائمة الأول بدل قفل النافذة
                if (el.id === 'detailsModal' && el.dataset.mode === 'detail' && typeof backToDayList === 'function') {
                    const t = document.getElementById('modalDateTitle');
                    const d = t && t.dataset.date;
                    const n = d ? state.bookings.filter(b => b.startDate === d && (state.view === 'dashboard' || !state.selectedHall || b.hallId === state.selectedHall.id)).length : 0;
                    if (n > 1) { backToDayList(); reconcile(); return; }
                }
                stack.pop();
                tryClose(el);
            }

            window.addEventListener('popstate', function (e) {
                if (busy) { busy = false; reconcile(); return; }
                depth = (e.state && e.state.restaModal) || 0;
                if (stack.length > depth) closeTop();
                else reconcile();
            });

            // شاشات بتتضاف للصفحة بالجافاسكريبت
            new MutationObserver(function (muts) {
                muts.forEach(m => {
                    m.addedNodes.forEach(n => {
                        if (n.nodeType === 1 && n.classList.contains('fixed') && n.classList.contains('inset-0') && !IGNORE.includes(n.id)) dyn.add(n);
                    });
                    m.removedNodes.forEach(n => dyn.delete(n));
                });
                sync();
            }).observe(document.body, { childList: true });

            // لو الصفحة اتعمل لها ريفريش وهي على خطوة تبعنا، نفك الخطوات القديمة
            if (history.state && history.state.restaModal) { depth = history.state.restaModal; reconcile(); }
            sync();
        })();

// ─── فتح الحجز عند الضغط على الإشعار (بيناديها تطبيق الأندرويد) ───
window.openFromNotification = function (date, bookingId) {
    // إشعار الشات العام: نفتح الشات أول ما التطبيق يجهز
    if (String(bookingId) === '__chat') {
        let tries = 0;
        const t = setInterval(() => {
            tries++;
            const appEl = document.getElementById('app');
            if (state && state.isLoggedIn && appEl && appEl.style.display !== 'none' && typeof openGroupChat === 'function') {
                clearInterval(t);
                openGroupChat();
            } else if (tries > 240) clearInterval(t);
        }, 500);
        return;
    }
    if (!date && !bookingId) return;
    // لو اتنادت أكتر من مرة (فتح التطبيق + onNewIntent مثلًا) نلغي المحاولة القديمة ونكمل بالأحدث
    if (window.__notifOpenTimer) { clearInterval(window.__notifOpenTimer); window.__notifOpenTimer = null; }
    const POLL_MS = 300;
    const MAX_READY_TRIES = 400;   // ~120 ثانية للانتظار لحد ما التطبيق يجهز (تسجيل دخول/بصمة)
    const MAX_FIND_TRIES = 34;     // ~10 ثواني إضافية لانتظار وصول الحجز نفسه من السيرفر
    let readyTries = 0, findTries = 0, serverChecked = false, finished = false;
    const idStr = bookingId ? String(bookingId) : '';
    const stop = () => { finished = true; clearInterval(timer); window.__notifOpenTimer = null; };
    const fmtDate = d => d ? String(d).split('-').reverse().join('/') : '';

    // الحجز اتحذف: رسالة قصيرة بس (من غير ما نفتح أي شاشة)
    const announceDeleted = () => {
        let msg = 'تم حذف هذا الحجز' + (date ? ' (بتاريخ ' + fmtDate(date) + ')' : '');
        try {
            // لو في إشعار حذف واحد بس على نفس التاريخ نستخدم نصه (فيه اسم الحجز)
            const dels = (state.notifications || []).filter(n => n.type === 'delete' && date && n.bookingDate === date);
            if (dels.length === 1 && dels[0].text) {
                // لو اتسجل من لحظات يبقى التوست بتاعه لسه ظاهر من المزامنة — ما نكررش
                if (Date.now() - Number(dels[0].id) < 8000) return;
                msg = dels[0].text;
            }
        } catch (e) {}
        showToast(msg, 'error');
    };

    // نسأل السيرفر مرة واحدة (قراءة فقط): هل الحجز لسه موجود؟ وتاريخه الحالي إيه؟
    // (مهم: النسخة المحلية ممكن تكون قديمة لو الحجز اتنقل لتاريخ تاني قبل ما التطبيق يتزامن)
    let serverBooking = null, serverFailed = false, syncKicked = false, syncTries = 0;
    const checkServer = () => {
        serverChecked = true;
        try {
            db.ref('bookings').once('value').then(snap => {
                if (finished) return;
                const sb = fbValToArray(snap.val()).find(b => b && String(b.id) === idStr);
                if (!sb) { stop(); announceDeleted(); return; }
                serverBooking = sb;
            }).catch(() => { serverFailed = true; });
        } catch (e) { serverFailed = true; }
    };

    const timer = setInterval(() => {
        if (finished) return;
        const ready = typeof state !== 'undefined' && state.currentUserEmail
            && Array.isArray(state.bookings) && state.bookings.length > 0
            && typeof renderDayDetails === 'function';
        if (!ready) {
            if (++readyTries > MAX_READY_TRIES) stop();
            return;
        }
        try {
            if (idStr) {
                if (!serverChecked) checkServer();
                // نستنى رد السيرفر (لو ما ردّش أو فشل نكمل بالنسخة المحلية زي الأول)
                if (!serverBooking && !serverFailed && ++findTries <= MAX_FIND_TRIES) return;
            }
            const booking = idStr ? state.bookings.find(b => String(b.id) === idStr) : null;

            if (serverBooking) {
                const inSync = booking && booking.startDate === serverBooking.startDate;
                if (!inSync) {
                    // النسخة المحلية قديمة (الحجز اتنقل/اتعدّل): نطلب مزامنة عادية ونستنى توصل
                    if (!syncKicked) { syncKicked = true; try { syncToCloud(true); } catch (e) {} }
                    if (++syncTries <= MAX_FIND_TRIES) return;
                    stop();
                    renderDayDetails(serverBooking.startDate, { bookingId: null, fresh: true, forceList: true });
                    return;
                }
            } else if (idStr && !booking && ++findTries <= MAX_FIND_TRIES) {
                return; // السيرفر ما ردّش ولسه ماوصلش من المزامنة — نستنى
            }

            stop();
            if (booking) {
                // نفتح الحجز نفسه على تاريخه الفعلي (حتى لو تاريخ الإشعار قديم بعد نقل/تعديل)
                renderDayDetails(booking.startDate, { bookingId: booking.id, fresh: true });
            } else if (date) {
                // مفيش معرّف حجز (أو السيرفر مردّش): نفتح قائمة اليوم دايمًا ومش حجز عشوائي
                renderDayDetails(date, { bookingId: null, fresh: true, forceList: true });
            }
        } catch (e) { stop(); }
    }, POLL_MS);
    window.__notifOpenTimer = timer;
};

// ===== إصلاح: شريط الإجمالي الثابت يفضل فوق الكيبورد دايمًا (نافذة الحجز) =====
// بعض المتصفحات/WebView بتفتح الكيبورد فوق الصفحة من غير ما تصغّر مساحتها، فالشريط اللي في آخر النافذة بيستخبى وراه.
// بنقيس المساحة المرئية الفعلية (visualViewport) ونضبط ارتفاع النافذة عليها بس وقت ظهور الكيبورد.
// (من غير أي scroll تلقائي جوه الحلقة، وبنكتب القيم بس لو اتغيرت — عشان ما يحصلش اهتزاز)
(function () {
    const vv = window.visualViewport;
    if (!vv) return;
    let last = '';
    let raf = 0;
    function apply() {
        raf = 0;
        try {
            const modal = document.getElementById('globalBookingModal');
            if (!modal) return;
            const panel = modal.firstElementChild;
            const kbOpen = !modal.classList.contains('hidden') && (window.innerHeight - vv.height) > 120;
            const key = kbOpen ? Math.round(vv.offsetTop) + '|' + Math.round(vv.height) : 'off';
            if (key === last) return;
            last = key;
            if (kbOpen) {
                modal.style.setProperty('bottom', 'auto', 'important');
                modal.style.setProperty('top', Math.round(vv.offsetTop) + 'px', 'important');
                modal.style.setProperty('height', Math.round(vv.height) + 'px', 'important');
                if (panel) panel.style.setProperty('max-height', Math.max(200, Math.round(vv.height) - 20) + 'px', 'important');
            } else {
                ['bottom', 'top', 'height'].forEach(p => modal.style.removeProperty(p));
                if (panel) panel.style.removeProperty('max-height');
            }
        } catch (e) {}
    }
    function sync() { if (!raf) raf = requestAnimationFrame(apply); }
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
    document.addEventListener('focusout', () => setTimeout(sync, 200));
    // تمرير الحقل لمنتصف الشاشة مرة واحدة بعد استقرار الكيبورد (مش مع كل تغيير)
    let focusTimer = 0;
    document.addEventListener('focusin', (e) => {
        const el = e.target;
        const modal = document.getElementById('globalBookingModal');
        if (!modal || !el || !modal.contains(el) || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
        clearTimeout(focusTimer);
        focusTimer = setTimeout(() => {
            try {
                if (window.innerHeight - vv.height <= 120) return;
                const r = el.getBoundingClientRect();
                if (r.top < vv.offsetTop + 60 || r.bottom > vv.offsetTop + vv.height - 70) el.scrollIntoView({ block: 'center' });
            } catch (err) {}
        }, 450);
    });
})();

// ===== رسائل التحذير: نافذة بتصميم التطبيق بدل رسالة المتصفح (اللي بتكتب "The page at ... says") =====
(function () {
    const queue = [];
    let showing = false;
    function next() {
        if (showing || !queue.length) return;
        showing = true;
        const msg = queue.shift();
        const dark = document.documentElement.classList.contains('dark');
        const ov = document.createElement('div');
        ov.setAttribute('role', 'alertdialog');
        ov.setAttribute('aria-modal', 'true');
        ov.dir = 'rtl';
        ov.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,.55);';
        const box = document.createElement('div');
        box.style.cssText = 'width:100%;max-width:380px;border-radius:22px;padding:22px 20px 16px;box-shadow:0 20px 50px rgba(0,0,0,.35);border:1px solid ' + (dark ? '#3a2a2c' : '#eadfc8') + ';background:' + (dark ? '#241a1b' : '#fff') + ';color:' + (dark ? '#f3e9e9' : '#1e293b') + ';font-family:inherit;';
        const bar = document.createElement('div');
        bar.style.cssText = 'height:4px;width:44px;border-radius:4px;background:#A88A45;margin:0 0 14px;';
        const p = document.createElement('div');
        p.style.cssText = 'font-size:16px;font-weight:700;line-height:1.9;white-space:pre-wrap;word-break:break-word;';
        p.textContent = msg;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'حسناً';
        btn.style.cssText = 'display:block;margin:18px 0 0 auto;min-width:96px;padding:10px 22px;border:0;border-radius:14px;background:#6E1418;color:#fff;font-weight:900;font-size:15px;font-family:inherit;cursor:pointer;';
        function close() {
            document.removeEventListener('keydown', onKey, true);
            ov.remove();
            showing = false;
            next();
        }
        function onKey(e) { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); close(); } }
        btn.addEventListener('click', close);
        document.addEventListener('keydown', onKey, true);
        box.appendChild(bar); box.appendChild(p); box.appendChild(btn);
        ov.appendChild(box);
        document.body.appendChild(ov);
        try { btn.focus(); } catch (e) {}
    }
    window.alert = function (message) {
        queue.push(message === undefined || message === null ? '' : String(message));
        next();
    };
})();

        // ─── فتح الشات العام تلقائيًا لو فيه رسالة لسه ما اتقرتش ──────────────
        // عند فتح التطبيق أو الرجوع له. بعد ما الرسالة تتشاف بتتسجل مقروءة فمش بيفتح تاني.
        var _gcAutoTimer = null;
        function _gcAutoOpen() {
            clearTimeout(_gcAutoTimer);
            let tries = 0;
            (function attempt() {
                if (document.visibilityState !== 'visible' || _chatModalOpen()) return;
                // لو قفل البصمة ظاهر نستنى لحد ما يتفتح (بحد أقصى دقيقة)
                if (_biometricLockVisible()) { if (++tries < 120) _gcAutoTimer = setTimeout(attempt, 500); return; }
                if (_gcUnreadCount() > 0) openGroupChat();
            })();
        }
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState !== 'visible') return;
            // مهلة قصيرة لحد ما الرسائل الجديدة توصل بعد الرجوع من الخلفية
            clearTimeout(_gcAutoTimer);
            _gcAutoTimer = setTimeout(_gcAutoOpen, 1200);
        });

        // ─── 😀 لوحة الإيموجي (للشات العام والخاص) ──────────────────────────
        (function setupChatEmoji() {
            const input = document.getElementById('chatInput');
            if (!input || document.getElementById('chatEmojiBtn')) return;
            const row = input.parentElement;

            const panel = document.createElement('div');
            panel.className = 'hidden bg-white border-t border-slate-100 p-2 flex flex-wrap justify-center gap-1 overflow-y-auto shrink-0';
            panel.style.maxHeight = '9rem';
            '😀 😁 😂 🤣 😊 😍 😘 😎 🤔 😅 😉 🙄 😴 😢 😭 😡 👍 👎 👌 👏 🙏 💪 🤝 ✌️ 👋 ❤️ 💔 🔥 ⭐ 🎉 🎊 🌹 💐 💍 👰 🤵 🎂 ☕ 🍽️ 🏊 🛥️ 📅 ⏰ 📞 📍 💰 ✅ ❌ ⚠️ ❓'.split(' ').forEach(emoji => {
                const b = document.createElement('button');
                b.type = 'button';
                b.textContent = emoji;
                b.className = 'w-10 h-10 text-2xl rounded-lg hover:bg-slate-100';
                b.addEventListener('click', () => {
                    if (input.value.length + emoji.length > input.maxLength) return;
                    input.setRangeText(emoji, input.selectionStart, input.selectionEnd, 'end');
                });
                panel.appendChild(b);
            });

            const toggle = document.createElement('button');
            toggle.id = 'chatEmojiBtn';
            toggle.type = 'button';
            toggle.title = 'إيموجي';
            toggle.textContent = '😊';
            toggle.className = 'w-11 h-11 shrink-0 rounded-xl bg-slate-50 border border-slate-200 text-xl';
            toggle.addEventListener('click', () => {
                if (panel.classList.toggle('hidden') === false) input.blur(); // نقفل الكيبورد عشان اللوحة تبان
            });

            row.insertBefore(toggle, input);
            row.parentElement.insertBefore(panel, row);
        })();

        // ─── الشات العام: رد، تثبيت، ربط بحجز، منشن ─────────────────────────
        var _gcReply = null, _gcPinned = null, _gcPinRef = null, _gcDividerKey = '';
        const _GC_REPLY_RE = /^↩ ([^\n:]{1,40}): ([^\n]*)\n([\s\S]*)$/;
        const _GC_BOOKING_RE = /^📅 حجز: (\d{4}-\d{2}-\d{2}) \| (.+)$/;

        function _gcBody(text) { const x = String(text || '').match(_GC_REPLY_RE); return x ? x[3] : String(text || ''); }
        function _gcPlainName(m) { return _gcDisplayName(m).replace(' (زائر)', ''); }
        function _gcMyName(id) { return _gcPlainName({ from: id.key, name: id.name }); }
        function _gcMentionsMe(m, id) {
            const tag = '@' + _gcMyName(id);
            return _gcBody(m && m.text).split(tag).slice(1).some(after => !/^[\p{L}\p{N}_]/u.test(after));
        }
        function _gcFootButton(label, title, onClick) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'text-[11px] font-bold opacity-80 hover:opacity-100';
            b.textContent = label;
            b.title = title;
            b.onclick = onClick;
            return b;
        }

        // عرض نص الرسالة: الاقتباس، كارت الحجز، وتمييز المنشن (كله textContent — بدون HTML)
        function _gcFillText(el, text, id, mine) {
            const r = text.match(_GC_REPLY_RE);
            if (r) {
                const q = document.createElement('div');
                q.className = 'text-[11px] rounded-lg px-2 py-1 mb-1 ' + (mine ? 'bg-white/15' : 'bg-white');
                q.style.borderInlineStart = '3px solid #A88A45';
                q.textContent = r[1] + ': ' + r[2];
                el.appendChild(q);
                text = r[3];
            }
            const bk = text.match(_GC_BOOKING_RE);
            if (bk) {
                const card = document.createElement('button');
                card.className = 'block w-full text-start rounded-xl border px-3 py-2 font-bold ' + (mine ? 'border-white/40' : 'bg-white border-slate-200');
                card.textContent = '📅 ' + bk[1] + ' — ' + bk[2];
                card.type = 'button';
                card.onclick = () => _gcOpenBooking(bk[1], bk[2]);
                el.appendChild(card);
                return;
            }
            text.split(/(@[\p{L}\p{N}_]+)/u).forEach(part => {
                if (part.charAt(0) !== '@') { el.appendChild(document.createTextNode(part)); return; }
                const tag = document.createElement('b');
                tag.textContent = part;
                if (!mine) tag.style.color = '#6E1418';
                el.appendChild(tag);
            });
        }

        // ── الرد ──
        function _gcSetReply(m) {
            const bar = document.getElementById('gcReplyBar');
            _gcReply = m ? { name: _gcPlainName(m).replace(/[:\n]/g, ' ').slice(0, 40), snippet: _gcBody(m.text).replace(/\s+/g, ' ').slice(0, 60) } : null;
            if (!bar) return;
            bar.classList.toggle('hidden', !_gcReply);
            if (_gcReply) {
                bar.firstChild.textContent = '↩ ' + _gcReply.name + ': ' + _gcReply.snippet;
                const inp = document.getElementById('chatInput');
                if (inp) inp.focus();
            }
        }

        // ── التثبيت (للأدمن) ──
        function _gcPin(key, m) {
            db.ref('groupChatPin').set({ id: key, from: m.from, name: m.name || '', text: String(m.text || '').slice(0, 500), ts: firebase.database.ServerValue.TIMESTAMP })
                .then(() => showToast('📌 تم تثبيت الرسالة', 'success'))
                .catch(() => showToast('تعذّر التثبيت — راجع قواعد Firebase', 'error'));
        }
        function _gcWatchPin() {
            _gcUnwatchPin();
            _gcPinRef = db.ref('groupChatPin');
            _gcPinRef.on('value', snap => { _gcPinned = snap.val(); _gcRenderPin(); }, err => console.warn('pin listener failed:', err && err.code));
        }
        function _gcUnwatchPin() {
            if (_gcPinRef) _gcPinRef.off('value');
            _gcPinRef = null; _gcPinned = null; _gcRenderPin();
        }
        function _gcRenderPin() {
            const bar = document.getElementById('gcPinBar');
            if (!bar) return;
            const show = !!(_gcOpen && _gcPinned);
            bar.classList.toggle('hidden', !show);
            if (!show) return;
            bar.firstChild.textContent = '📌 ' + _gcPlainName(_gcPinned) + ': ' + _gcBody(_gcPinned.text);
            bar.lastChild.classList.toggle('hidden', state.currentUserEmail !== ADMIN_EMAIL);
        }

        // ── ربط الرسالة بحجز (الزائر = موظف للاطلاع، فبيشوف ويفتح زي الباقي) ──
        function _gcBookingLabel(b) {
            const hall = findHall(b.hallId);
            const client = String(b.companyName || '').replace(/\s+/g, ' ').trim().slice(0, 60);
            return ((hall && hall.name) || 'حجز') + (b.startTime ? ' ' + b.startTime : '') + (client ? ' — ' + client : '');
        }
        function _gcOpenBooking(date, label) {
            const found = state.bookings.find(b => b.startDate === date && _gcBookingLabel(b) === label)
                || state.bookings.find(b => b.startDate === date);
            if (!found) { showToast('الحجز ده مش موجود دلوقتي', 'error'); return; }
            closeChatModal();
            const view = state.view;
            state.view = 'dashboard'; // عشان فلتر القاعة المختارة ما يخفيش الحجز
            try { showDayDetails(date, found.id); } finally { state.view = view; }
        }

        (function setupGroupChatTools() {
            const input = document.getElementById('chatInput');
            const box = document.getElementById('chatMessages');
            if (!input || !box || document.getElementById('gcPinBar')) return;
            const row = input.parentElement, pane = row.parentElement;
            const make = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; };
            const bar = (id, cls, onClose) => {
                const w = make('div', 'hidden flex items-start gap-2 px-3 py-2 text-xs shrink-0 ' + cls);
                w.id = id;
                const t = make('div', 'flex-1 min-w-0 overflow-y-auto');
                t.style.cssText = 'max-height:3.5rem;white-space:pre-wrap;word-break:break-word';
                const x = make('button', 'shrink-0 font-black px-2', '✕');
                x.type = 'button';
                x.onclick = onClose;
                w.append(t, x);
                return w;
            };
            pane.insertBefore(bar('gcPinBar', 'bg-amber-50 text-slate-800 border-b border-amber-200',
                () => db.ref('groupChatPin').remove().catch(() => showToast('تعذّر إلغاء التثبيت', 'error'))), box);
            pane.insertBefore(bar('gcReplyBar', 'bg-slate-100 text-slate-700', () => _gcSetReply(null)), row);

            // قائمة الاختيار (للحجوزات وللمنشن)
            const list = make('div', 'hidden overflow-y-auto shrink-0 bg-white border-t border-slate-100');
            list.style.maxHeight = '10rem';
            pane.insertBefore(list, row);
            const showList = (items) => {
                list.textContent = '';
                items.forEach(([label, pick]) => {
                    const b = make('button', 'block w-full text-start px-3 py-2 text-sm text-slate-800 hover:bg-slate-100', label);
                    b.type = 'button';
                    b.onclick = () => { list.classList.add('hidden'); pick(); };
                    list.appendChild(b);
                });
                list.classList.toggle('hidden', !items.length);
            };

            const bookingBtn = make('button', 'w-11 h-11 shrink-0 rounded-xl bg-slate-50 border border-slate-200 text-xl', '📅');
            bookingBtn.type = 'button';
            bookingBtn.title = 'إرفاق حجز';
            bookingBtn.onclick = () => {
                if (!list.classList.contains('hidden')) { list.classList.add('hidden'); return; }
                const now = new Date();
                const today = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
                const upcoming = state.bookings.filter(b => b.startDate >= today)
                    .sort((a, b) => (a.startDate + (a.startTime || '')).localeCompare(b.startDate + (b.startTime || '')))
                    .slice(0, 40);
                if (!upcoming.length) { showToast('مفيش حجوزات قادمة', 'error'); return; }
                showList(upcoming.map(b => [b.startDate + ' — ' + _gcBookingLabel(b), () => {
                    const draft = input.value;
                    input.value = '📅 حجز: ' + b.startDate + ' | ' + _gcBookingLabel(b);
                    sendGroupMessage();
                    input.value = draft;
                }]));
            };
            row.insertBefore(bookingBtn, input);

            // اقتراح الأسماء بعد كتابة @
            input.addEventListener('input', () => {
                const before = input.value.slice(0, input.selectionStart);
                const at = _gcOpen && before.match(/@([\p{L}\p{N}_]*)$/u);
                if (!at) { list.classList.add('hidden'); return; }
                const id = _gcIdentity();
                const names = [...new Set(_gcMsgs.filter(m => !id || m.from !== id.key).map(_gcPlainName))]
                    .filter(n => /^[\p{L}\p{N}_]+$/u.test(n) && n.toLowerCase().startsWith(at[1].toLowerCase()));
                showList(names.map(n => ['@' + n, () => {
                    input.setRangeText('@' + n + ' ', before.length - at[0].length, before.length, 'end');
                    input.focus();
                }]));
            });

            // زر الحجز للشات العام بس، وتنضيف الأشرطة في الشات الخاص
            new MutationObserver(() => {
                bookingBtn.classList.toggle('hidden', !_gcOpen);
                list.classList.add('hidden');
                if (!_gcOpen) _gcSetReply(null);
                _gcRenderPin();
            }).observe(document.getElementById('chatTitle'), { childList: true });
        })();
