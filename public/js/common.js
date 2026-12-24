/* ==========================================================================
   Fortune Gems (FL) — Shared Core JS
   Header, Footer, Starfield Canvas, Auth, Cart Drawer, Toasts, GDPR Cookie Banner
   ========================================================================== */

(function () {
  const CART_KEY = 'fg_guest_cart_v1';
  const CONSENT_KEY = 'fg_cookie_consent_v1';
  const TOKEN_KEY = 'fg_auth_token';

  const FALLBACK_IMAGES = {
    'pearl-locket': '/images/pearl-locket.jpg',
    'sapphire-locket': '/images/sapphire-locket.jpg',
    'emerald-ring': '/images/emerald-ring.jpg',
    'citrine-ring': '/images/citrine-ring.jpg',
    'amethyst-ring': '/images/amethyst-ring.jpg',
    'south-sea-pearl-ring': '/images/south-sea-pearl-ring.jpg',
    'ruby-locket': '/images/ruby-locket.jpg',
    'moonstone-locket': '/images/moonstone-locket.jpg',
  };

  window.FG = {
    user: null,
    cart: [],
    initialized: false,

    formatMoney(n) {
      return '$' + Number(n || 0).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    },

    escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    },

    getToken() {
      try {
        return localStorage.getItem(TOKEN_KEY) || '';
      } catch {
        return '';
      }
    },

    setToken(token) {
      try {
        if (token) localStorage.setItem(TOKEN_KEY, token);
        else localStorage.removeItem(TOKEN_KEY);
      } catch { /* ignore */ }
    },

    async api(url, options = {}) {
      const headers = Object.assign(
        { 'Content-Type': 'application/json' },
        options.headers || {}
      );
      const token = this.getToken();
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch(url, {
        credentials: 'same-origin',
        ...options,
        headers,
      });
      let data = {};
      try {
        data = await res.json();
      } catch {
        data = {};
      }
      if (!res.ok) {
        const err = new Error(data.error || `Request failed (${res.status})`);
        err.status = res.status;
        err.data = data;
        throw err;
      }
      return data;
    },

    toast(message, type = 'gold') {
      let wrap = document.getElementById('toast-container');
      if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'toast-container';
        document.body.appendChild(wrap);
      }
      const el = document.createElement('div');
      const icon = type === 'error' ? '✕' : type === 'success' ? '✦' : '✧';
      const accent = type === 'error' ? 'text-rose-400' : 'text-amber-300';
      el.className = 'fg-toast flex items-start gap-3 text-sm';
      el.innerHTML = `<span class="${accent} font-bold text-base leading-none mt-0.5">${icon}</span><span>${this.escapeHtml(message)}</span>`;
      wrap.appendChild(el);
      setTimeout(() => {
        el.style.transition = 'opacity 0.35s ease, transform 0.35s ease';
        el.style.opacity = '0';
        el.style.transform = 'translateX(24px)';
        setTimeout(() => el.remove(), 380);
      }, 3600);
    },

    imgFallback(imgEl) {
      if (!imgEl || imgEl.dataset.fallbackApplied) return;
      imgEl.dataset.fallbackApplied = '1';
      imgEl.src = '/images/logo.svg';
      imgEl.classList.add('p-10', 'object-contain');
    },

    // ── Auth State ───────────────────────────────────────────────────────────
    async loadUser() {
      try {
        const data = await this.api('/api/auth/me');
        this.user = data.user;
      } catch {
        this.user = null;
      }
      return this.user;
    },

    async logout() {
      try {
        await this.api('/api/auth/logout', { method: 'POST' });
      } catch { /* ignore */ }
      this.setToken('');
      this.user = null;
      this.toast('Signed out from Fortune Gems (FL).');
      this.updateHeaderAuth();
      setTimeout(() => {
        window.location.href = '/index.html';
      }, 500);
    },

    // ── Cart Management (Guest localStorage + Server sync on login) ──────────
    getGuestCart() {
      try {
        return JSON.parse(localStorage.getItem(CART_KEY) || '[]');
      } catch {
        return [];
      }
    },

    saveGuestCart(items) {
      try {
        localStorage.setItem(CART_KEY, JSON.stringify(items));
      } catch { /* ignore */ }
    },

    async loadCart() {
      if (this.user) {
        try {
          const data = await this.api('/api/cart');
          this.cart = data.items || [];
        } catch {
          this.cart = this.getGuestCart();
        }
      } else {
        this.cart = this.getGuestCart();
      }
      this.updateCartUI();
      return this.cart;
    },

    async syncGuestCartOnLogin() {
      const guest = this.getGuestCart();
      if (guest.length) {
        try {
          await this.api('/api/cart/sync', {
            method: 'POST',
            body: JSON.stringify({ items: guest }),
          });
          this.saveGuestCart([]);
        } catch { /* ignore */ }
      }
      await this.loadCart();
    },

    async addToCart(product, quantity = 1, variant = 'Standard') {
      if (!product || !product.id) return;
      if (this.user) {
        try {
          await this.api('/api/cart', {
            method: 'POST',
            body: JSON.stringify({ product_id: product.id, quantity, variant }),
          });
          await this.loadCart();
        } catch (err) {
          this.toast(err.message, 'error');
          return;
        }
      } else {
        const items = this.getGuestCart();
        const existing = items.find(
          (i) => Number(i.product_id) === Number(product.id) && i.variant === variant
        );
        if (existing) {
          existing.quantity += quantity;
        } else {
          items.push({
            id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            product_id: product.id,
            slug: product.slug,
            name: product.name,
            price: Number(product.price),
            image: product.image,
            category: product.category,
            quantity,
            variant,
          });
        }
        this.saveGuestCart(items);
        this.cart = items;
        this.updateCartUI();
      }
      this.toast(`${product.name} added to your bag.`, 'success');
      this.openCartDrawer();
    },

    async updateCartQty(itemId, newQty) {
      if (this.user) {
        await this.api(`/api/cart/${itemId}`, {
          method: 'PUT',
          body: JSON.stringify({ quantity: newQty }),
        });
        await this.loadCart();
      } else {
        let items = this.getGuestCart();
        if (newQty <= 0) {
          items = items.filter((i) => String(i.id) !== String(itemId));
        } else {
          const found = items.find((i) => String(i.id) === String(itemId));
          if (found) found.quantity = newQty;
        }
        this.saveGuestCart(items);
        this.cart = items;
        this.updateCartUI();
      }
      window.dispatchEvent(new CustomEvent('fg:cart-updated'));
    },

    async removeCartItem(itemId) {
      if (this.user) {
        await this.api(`/api/cart/${itemId}`, { method: 'DELETE' });
        await this.loadCart();
      } else {
        const items = this.getGuestCart().filter((i) => String(i.id) !== String(itemId));
        this.saveGuestCart(items);
        this.cart = items;
        this.updateCartUI();
      }
      window.dispatchEvent(new CustomEvent('fg:cart-updated'));
    },

    clearCartAfterOrder() {
      this.saveGuestCart([]);
      this.cart = [];
      this.updateCartUI();
    },

    getCartCount() {
      return this.cart.reduce((sum, i) => sum + Number(i.quantity || 0), 0);
    },

    getCartSubtotal() {
      return this.cart.reduce((sum, i) => sum + Number(i.price || 0) * Number(i.quantity || 0), 0);
    },

    // ── Shared Layout: Header & Footer ───────────────────────────────────────
    renderHeader() {
      const slot = document.getElementById('site-header');
      if (!slot) return;
      const path = window.location.pathname;
      const isActive = (p) =>
        (p === '/' && (path === '/' || path.endsWith('/index.html'))) ||
        (p !== '/' && path.includes(p))
          ? 'text-amber-300 border-b border-amber-300/70'
          : 'text-purple-100/85 hover:text-amber-200';

      slot.className = 'site-header sticky top-0 z-50';
      slot.innerHTML = `
        <div class="bg-gradient-to-r from-[#1c0c36] via-[#34165f] to-[#1c0c36] border-b border-amber-400/20 text-[11px] sm:text-xs text-amber-100/90 py-1.5 px-4 text-center tracking-wider">
          ✦ Complimentary Insured Worldwide Shipping on orders $250+ &nbsp;|&nbsp; Use code <strong class="text-amber-300">CELESTIAL10</strong> for 10% off your first treasure ✦
        </div>
        <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-20 flex items-center justify-between gap-4">
          <a href="/index.html" class="flex items-center gap-3 group shrink-0" aria-label="Fortune Gems FL Home">
            <img src="/images/logo.svg" alt="Fortune Gems (FL) Logo" class="w-11 h-11 drop-shadow-[0_0_12px_rgba(212,175,55,0.45)] transition-transform duration-500 group-hover:scale-105 group-hover:rotate-3" />
            <div class="leading-tight">
              <div class="font-display text-lg sm:text-xl font-bold tracking-[0.14em] gold-text">FORTUNE GEMS</div>
              <div class="text-[10px] tracking-[0.28em] text-purple-200/70 uppercase">Celestial Vault · FL</div>
            </div>
          </a>

          <nav class="hidden lg:flex items-center gap-7 text-sm font-medium tracking-wide" aria-label="Primary Navigation">
            <a href="/index.html" class="pb-1 transition-colors ${isActive('/')}">Home</a>
            <a href="/shop.html" class="pb-1 transition-colors ${isActive('shop.html')}">All Treasures</a>
            <a href="/shop.html?category=lockets" class="pb-1 transition-colors text-purple-100/85 hover:text-amber-200">Lockets</a>
            <a href="/shop.html?category=rings" class="pb-1 transition-colors text-purple-100/85 hover:text-amber-200">Rings</a>
            <a href="/blogs.html" class="pb-1 transition-colors ${isActive('blog')}">Journal</a>
            <a href="/about.html" class="pb-1 transition-colors ${isActive('about.html')}">Our Story</a>
          </nav>

          <div class="flex items-center gap-2 sm:gap-3">
            <div id="header-auth-slot" class="hidden sm:flex items-center gap-2"></div>
            <button type="button" id="cart-open-btn" class="relative flex items-center gap-2 px-3.5 py-2 rounded-full border border-amber-400/35 bg-purple-950/60 hover:bg-amber-400/15 text-amber-100 transition-all" aria-label="Open Shopping Bag">
              <svg class="w-4 h-4 text-amber-300" fill="none" stroke="currentColor" stroke-width="1.9" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"/></svg>
              <span class="hidden sm:inline text-xs font-semibold tracking-wider uppercase">Bag</span>
              <span id="cart-count-badge" class="min-w-[20px] h-5 px-1 rounded-full bg-amber-400 text-[#0b0616] text-[11px] font-bold flex items-center justify-center">0</span>
            </button>
            <button type="button" id="mobile-menu-btn" class="lg:hidden p-2 rounded-lg border border-amber-400/30 text-amber-200" aria-label="Toggle Menu">
              <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 6h16M4 12h16M4 18h16"/></svg>
            </button>
          </div>
        </div>
        <div id="mobile-nav" class="hidden lg:hidden border-t border-amber-400/15 bg-[#090414]/98 px-6 py-4 space-y-3 text-sm">
          <a href="/index.html" class="block py-1.5 text-purple-100 hover:text-amber-300">Home</a>
          <a href="/shop.html" class="block py-1.5 text-purple-100 hover:text-amber-300">All Treasures</a>
          <a href="/shop.html?category=lockets" class="block py-1.5 text-purple-100 hover:text-amber-300">Pearl & Gem Lockets</a>
          <a href="/shop.html?category=rings" class="block py-1.5 text-purple-100 hover:text-amber-300">Fortune Rings</a>
          <a href="/blogs.html" class="block py-1.5 text-purple-100 hover:text-amber-300">Celestial Journal (Blogs)</a>
          <a href="/about.html" class="block py-1.5 text-purple-100 hover:text-amber-300">Our Story & Contact</a>
          <div id="mobile-auth-slot" class="pt-3 border-t border-amber-400/15"></div>
        </div>
      `;

      document.getElementById('cart-open-btn')?.addEventListener('click', () => this.openCartDrawer());
      document.getElementById('mobile-menu-btn')?.addEventListener('click', () => {
        document.getElementById('mobile-nav')?.classList.toggle('hidden');
      });

      window.addEventListener('scroll', () => {
        slot.classList.toggle('scrolled', window.scrollY > 24);
      }, { passive: true });
    },

    updateHeaderAuth() {
      const slot = document.getElementById('header-auth-slot');
      const mobile = document.getElementById('mobile-auth-slot');
      if (this.user) {
        const isAdmin = this.user.role === 'admin';
        const html = `
          ${isAdmin ? '<a href="/admin.html" class="px-3 py-1.5 rounded-full text-xs font-semibold bg-amber-400/15 border border-amber-400/50 text-amber-200 hover:bg-amber-400/25 transition">Admin Panel</a>' : ''}
          <a href="/account.html" class="px-3.5 py-1.5 rounded-full text-xs font-semibold border border-purple-400/35 bg-purple-950/60 text-purple-100 hover:border-amber-300/60 transition flex items-center gap-1.5">
            <span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
            ${this.escapeHtml(this.user.name.split(' ')[0])}
          </a>
        `;
        if (slot) slot.innerHTML = html;
        if (mobile) {
          mobile.innerHTML = `
            <a href="/account.html" class="block py-1.5 text-amber-200">My Account (${this.escapeHtml(this.user.name)})</a>
            ${isAdmin ? '<a href="/admin.html" class="block py-1.5 text-amber-300 font-semibold">Admin Dashboard</a>' : ''}
            <button onclick="FG.logout()" class="mt-2 text-xs text-rose-300">Sign Out</button>
          `;
        }
      } else {
        if (slot) {
          slot.innerHTML = `<a href="/account.html" class="px-4 py-1.5 rounded-full text-xs font-semibold border border-amber-400/30 text-amber-100 hover:border-amber-300 hover:bg-amber-400/10 transition tracking-wide">Sign In</a>`;
        }
        if (mobile) {
          mobile.innerHTML = `<a href="/account.html" class="block py-1.5 text-amber-200 font-medium">Sign In / Create Account</a>`;
        }
      }
    },

    renderFooter() {
      const slot = document.getElementById('site-footer');
      if (!slot) return;
      const year = new Date().getFullYear();
      slot.className = 'relative z-10 border-t border-amber-400/20 bg-[#07030f]/95 mt-24';
      slot.innerHTML = `
        <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-10">
            <div>
              <a href="/index.html" class="flex items-center gap-3 mb-4">
                <img src="/images/logo.svg" alt="Fortune Gems FL" class="w-11 h-11" />
                <div>
                  <div class="font-display text-lg font-bold tracking-[0.14em] gold-text">FORTUNE GEMS</div>
                  <div class="text-[10px] tracking-[0.26em] text-purple-200/70 uppercase">FL Celestial Vault</div>
                </div>
              </a>
              <p class="text-sm text-purple-200/75 leading-relaxed">
                Curated natural pearls, astrology-inspired gemstones, and prosperity crystals lovingly set in 18k antique gold filigree lockets and rings.
              </p>
              <div class="mt-5 flex items-center gap-3 text-xs text-amber-200/80">
                <span class="px-2.5 py-1 rounded-full border border-amber-400/30 bg-purple-950/60">✦ Certified Natural</span>
                <span class="px-2.5 py-1 rounded-full border border-amber-400/30 bg-purple-950/60">✦ GDPR Compliant</span>
              </div>
            </div>

            <div>
              <h3 class="font-display text-sm tracking-[0.18em] text-amber-300 uppercase mb-4">Collections</h3>
              <ul class="space-y-2.5 text-sm text-purple-200/80">
                <li><a href="/shop.html" class="hover:text-amber-200 transition">All Lucky Treasures</a></li>
                <li><a href="/shop.html?category=lockets" class="hover:text-amber-200 transition">Gemstone & Pearl Lockets</a></li>
                <li><a href="/shop.html?category=rings" class="hover:text-amber-200 transition">Prosperity & Zodiac Rings</a></li>
                <li><a href="/shop.html?collection=Natural%20Pearls" class="hover:text-amber-200 transition">Natural Saltwater Pearls</a></li>
                <li><a href="/shop.html?collection=Prosperity%20Stones" class="hover:text-amber-200 transition">Wealth & Prosperity Stones</a></li>
              </ul>
            </div>

            <div>
              <h3 class="font-display text-sm tracking-[0.18em] text-amber-300 uppercase mb-4">Sacred Journal & Help</h3>
              <ul class="space-y-2.5 text-sm text-purple-200/80">
                <li><a href="/blogs.html" class="hover:text-amber-200 transition">Gemstone & Astrology Blogs</a></li>
                <li><a href="/about.html" class="hover:text-amber-200 transition">Our Heritage & Authenticity</a></li>
                <li><a href="/about.html#contact" class="hover:text-amber-200 transition">Concierge Contact</a></li>
                <li><a href="/account.html" class="hover:text-amber-200 transition">Account & Order Tracking</a></li>
                <li><a href="/sitemap.xml" class="hover:text-amber-200 transition">XML Sitemap</a></li>
              </ul>
            </div>

            <div>
              <h3 class="font-display text-sm tracking-[0.18em] text-amber-300 uppercase mb-4">Legal & Privacy</h3>
              <ul class="space-y-2.5 text-sm text-purple-200/80">
                <li><a href="/terms.html" class="hover:text-amber-200 transition">Terms & Conditions</a></li>
                <li><a href="/privacy.html" class="hover:text-amber-200 transition">Privacy Policy</a></li>
                <li><a href="/cookies.html" class="hover:text-amber-200 transition">Cookie Policy</a></li>
                <li><a href="/gdpr.html" class="hover:text-amber-200 transition">GDPR Rights Center</a></li>
                <li><button type="button" onclick="FG.openCookieModal()" class="text-amber-300 hover:underline transition">Manage Cookie Preferences</button></li>
              </ul>
            </div>
          </div>

          <div class="mt-12 pt-6 border-t border-amber-400/15 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-purple-200/60">
            <p>© ${year} Fortune Gems (FL). All rights reserved. Every stone tells a timeless story.</p>
            <p class="text-center sm:text-right">Crafted for metaphysical heritage & luxury collectors worldwide · <span class="text-amber-300/80">FL Sanctum</span></p>
          </div>
        </div>
      `;
    },

    // ── Slide-Over Mini Cart Drawer ──────────────────────────────────────────
    renderCartDrawer() {
      if (document.getElementById('cart-drawer-backdrop')) return;
      const backdrop = document.createElement('div');
      backdrop.id = 'cart-drawer-backdrop';
      backdrop.className = 'fixed inset-0 bg-black/70 backdrop-blur-sm z-[70] hidden opacity-0 transition-opacity duration-300';
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) this.closeCartDrawer();
      });

      const panel = document.createElement('aside');
      panel.id = 'cart-drawer-panel';
      panel.className = 'drawer-panel fixed top-0 right-0 h-full w-full max-w-md bg-gradient-to-b from-[#140926] to-[#07030e] border-l border-amber-400/30 z-[75] flex flex-col shadow-2xl';
      panel.innerHTML = `
        <div class="p-6 border-b border-amber-400/20 flex items-center justify-between">
          <div>
            <h2 class="font-display text-lg tracking-wider gold-text">Sanctuary Bag</h2>
            <p class="text-xs text-purple-200/70">Insured velvet-boxed delivery</p>
          </div>
          <button type="button" id="cart-close-btn" class="p-2 rounded-full border border-amber-400/30 text-amber-200 hover:bg-amber-400/10" aria-label="Close bag">✕</button>
        </div>
        <div id="cart-drawer-items" class="flex-1 overflow-y-auto p-6 space-y-4"></div>
        <div class="p-6 border-t border-amber-400/20 bg-[#0a0515]/90 space-y-4">
          <div class="flex items-center justify-between text-sm">
            <span class="text-purple-200/80">Estimated Subtotal</span>
            <span id="cart-drawer-subtotal" class="font-display text-lg text-amber-300 font-bold">$0.00</span>
          </div>
          <p class="text-[11px] text-emerald-300/85">✦ Free insured shipping unlocked on orders over $250.</p>
          <a href="/cart.html" class="btn-gold w-full py-3.5 rounded-full text-sm uppercase tracking-wider">Proceed to Checkout</a>
          <button type="button" onclick="FG.closeCartDrawer()" class="w-full text-xs text-purple-200/70 hover:text-amber-200 py-1">Continue Exploring</button>
        </div>
      `;
      document.body.appendChild(backdrop);
      document.body.appendChild(panel);
      document.getElementById('cart-close-btn')?.addEventListener('click', () => this.closeCartDrawer());
    },

    openCartDrawer() {
      const backdrop = document.getElementById('cart-drawer-backdrop');
      const panel = document.getElementById('cart-drawer-panel');
      if (!backdrop || !panel) return;
      this.updateCartUI();
      backdrop.classList.remove('hidden');
      requestAnimationFrame(() => {
        backdrop.classList.remove('opacity-0');
        panel.classList.add('open');
      });
    },

    closeCartDrawer() {
      const backdrop = document.getElementById('cart-drawer-backdrop');
      const panel = document.getElementById('cart-drawer-panel');
      if (!backdrop || !panel) return;
      backdrop.classList.add('opacity-0');
      panel.classList.remove('open');
      setTimeout(() => backdrop.classList.add('hidden'), 320);
    },

    updateCartUI() {
      const badge = document.getElementById('cart-count-badge');
      if (badge) badge.textContent = String(this.getCartCount());

      const list = document.getElementById('cart-drawer-items');
      const subtotalEl = document.getElementById('cart-drawer-subtotal');
      if (subtotalEl) subtotalEl.textContent = this.formatMoney(this.getCartSubtotal());
      if (!list) return;

      if (!this.cart.length) {
        list.innerHTML = `
          <div class="text-center py-14">
            <div class="text-4xl mb-3 opacity-60">✧</div>
            <p class="font-display text-amber-200 tracking-wide">Your bag awaits its treasure</p>
            <p class="text-xs text-purple-200/70 mt-2 mb-6">Explore luminous pearls and astrology-inspired gemstones.</p>
            <a href="/shop.html" class="btn-ghost-gold px-5 py-2 rounded-full text-xs uppercase tracking-wider">Browse Vault</a>
          </div>`;
        return;
      }

      list.innerHTML = this.cart.map((item) => `
        <div class="flex gap-3.5 p-3 rounded-xl bg-purple-950/40 border border-amber-400/20">
          <img src="${this.escapeHtml(item.image)}" alt="${this.escapeHtml(item.name)}" onerror="FG.imgFallback(this)" class="w-16 h-16 rounded-lg object-cover border border-amber-400/25 shrink-0" />
          <div class="flex-1 min-w-0">
            <a href="/product.html?slug=${encodeURIComponent(item.slug || '')}" class="font-display text-xs font-semibold text-amber-100 hover:text-amber-300 line-clamp-1">${this.escapeHtml(item.name)}</a>
            <p class="text-[11px] text-purple-200/70 mt-0.5">${this.escapeHtml(item.variant || 'Standard')}</p>
            <div class="mt-2 flex items-center justify-between">
              <div class="flex items-center gap-2 border border-amber-400/25 rounded-full px-2 py-0.5 text-xs">
                <button type="button" onclick="FG.updateCartQty('${this.escapeHtml(item.id)}', ${item.quantity - 1})" class="text-amber-200 hover:text-white px-1">−</button>
                <span class="min-w-[16px] text-center">${item.quantity}</span>
                <button type="button" onclick="FG.updateCartQty('${this.escapeHtml(item.id)}', ${item.quantity + 1})" class="text-amber-200 hover:text-white px-1">+</button>
              </div>
              <span class="text-xs font-semibold text-amber-300">${this.formatMoney(item.price * item.quantity)}</span>
            </div>
          </div>
          <button type="button" onclick="FG.removeCartItem('${this.escapeHtml(item.id)}')" class="text-purple-300/60 hover:text-rose-400 text-xs self-start" aria-label="Remove item">✕</button>
        </div>
      `).join('');
    },

    // ── GDPR Cookie Consent Banner & Preferences Modal ───────────────────────
    getConsent() {
      try {
        return JSON.parse(localStorage.getItem(CONSENT_KEY) || 'null');
      } catch {
        return null;
      }
    },

    async saveConsent(prefs) {
      const existing = this.getConsent();
      const consentId = existing?.consent_id || `flc_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      const record = {
        consent_id: consentId,
        necessary: true,
        preferences: Boolean(prefs.preferences),
        analytics: Boolean(prefs.analytics),
        marketing: Boolean(prefs.marketing),
        saved_at: new Date().toISOString(),
      };
      try {
        localStorage.setItem(CONSENT_KEY, JSON.stringify(record));
      } catch { /* ignore */ }
      try {
        await this.api('/api/consent', {
          method: 'POST',
          body: JSON.stringify(record),
        });
      } catch { /* non-blocking */ }
      document.getElementById('fg-cookie-banner')?.remove();
      document.getElementById('fg-cookie-modal')?.remove();
      this.toast('Your privacy & cookie preferences have been saved.');
    },

    renderCookieBanner() {
      if (this.getConsent()) return;
      if (document.getElementById('fg-cookie-banner')) return;
      const banner = document.createElement('div');
      banner.id = 'fg-cookie-banner';
      banner.className = 'fixed bottom-3 left-3 right-3 z-[85] max-w-5xl mx-auto px-4 sm:px-6 py-3.5 rounded-2xl mystic-card border border-amber-400/45 shadow-2xl';
      banner.setAttribute('role', 'dialog');
      banner.setAttribute('aria-label', 'Cookie Consent Banner');
      banner.innerHTML = `
        <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div class="flex items-start md:items-center gap-2.5 text-xs text-purple-100/85">
            <span class="text-lg text-amber-300 leading-none shrink-0">✦</span>
            <p class="leading-snug">
              <strong class="font-display text-amber-200 tracking-wide">Cookie Choices (GDPR):</strong>
              We use essential cookies for your bag &amp; login, plus optional cookies for personalization. See our
              <a href="/cookies.html" class="text-amber-300 underline">Cookie</a> &amp;
              <a href="/privacy.html" class="text-amber-300 underline">Privacy Policies</a>.
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <button type="button" id="cookie-accept-all" class="btn-gold px-4 py-1.5 rounded-full text-xs">Accept All</button>
            <button type="button" id="cookie-reject-opt" class="btn-ghost-gold px-3.5 py-1.5 rounded-full text-xs">Essential Only</button>
            <button type="button" id="cookie-customize" class="px-2 py-1.5 text-xs text-purple-200 hover:text-amber-200 underline">Customize</button>
          </div>
        </div>
      `;
      document.body.appendChild(banner);
      document.getElementById('cookie-accept-all')?.addEventListener('click', () =>
        this.saveConsent({ preferences: true, analytics: true, marketing: true })
      );
      document.getElementById('cookie-reject-opt')?.addEventListener('click', () =>
        this.saveConsent({ preferences: false, analytics: false, marketing: false })
      );
      document.getElementById('cookie-customize')?.addEventListener('click', () =>
        this.openCookieModal()
      );
    },

    openCookieModal() {
      document.getElementById('fg-cookie-modal')?.remove();
      const cur = this.getConsent() || { preferences: true, analytics: false, marketing: false };
      const modal = document.createElement('div');
      modal.id = 'fg-cookie-modal';
      modal.className = 'fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4';
      modal.innerHTML = `
        <div class="w-full max-w-lg rounded-2xl mystic-card border border-amber-400/45 p-6 sm:p-7 space-y-5">
          <div class="flex items-start justify-between gap-4">
            <div>
              <h2 class="font-display text-lg gold-text">Cookie Preferences Center</h2>
              <p class="text-xs text-purple-200/75 mt-1">Manage your consent choices under GDPR Articles 6 &amp; 7.</p>
            </div>
            <button type="button" id="cookie-modal-close" class="text-amber-200 hover:text-white text-lg">✕</button>
          </div>
          <div class="space-y-3 text-xs">
            <label class="flex items-start justify-between gap-4 p-3 rounded-xl bg-purple-950/50 border border-amber-400/20">
              <div>
                <div class="font-semibold text-amber-100">Strictly Necessary Cookies</div>
                <p class="text-purple-200/70 mt-0.5">Required for login security, cart persistence, and checkout. Always active.</p>
              </div>
              <input type="checkbox" checked disabled class="mt-1 accent-amber-400" />
            </label>
            <label class="flex items-start justify-between gap-4 p-3 rounded-xl bg-purple-950/50 border border-amber-400/20 cursor-pointer">
              <div>
                <div class="font-semibold text-amber-100">Preferences Cookies</div>
                <p class="text-purple-200/70 mt-0.5">Remember your zodiac finder selections and display choices.</p>
              </div>
              <input type="checkbox" id="pref-preferences" ${cur.preferences ? 'checked' : ''} class="mt-1 accent-amber-400" />
            </label>
            <label class="flex items-start justify-between gap-4 p-3 rounded-xl bg-purple-950/50 border border-amber-400/20 cursor-pointer">
              <div>
                <div class="font-semibold text-amber-100">Analytics Cookies</div>
                <p class="text-purple-200/70 mt-0.5">Help us understand which gemstone guides and lockets delight visitors most.</p>
              </div>
              <input type="checkbox" id="pref-analytics" ${cur.analytics ? 'checked' : ''} class="mt-1 accent-amber-400" />
            </label>
            <label class="flex items-start justify-between gap-4 p-3 rounded-xl bg-purple-950/50 border border-amber-400/20 cursor-pointer">
              <div>
                <div class="font-semibold text-amber-100">Marketing Cookies</div>
                <p class="text-purple-200/70 mt-0.5">Tailor exclusive seasonal gemstone offers and celestial drop notices.</p>
              </div>
              <input type="checkbox" id="pref-marketing" ${cur.marketing ? 'checked' : ''} class="mt-1 accent-amber-400" />
            </label>
          </div>
          <div class="flex flex-wrap justify-end gap-2.5 pt-2">
            <button type="button" id="cookie-save-sel" class="btn-ghost-gold px-4 py-2 rounded-full text-xs">Save Preferences</button>
            <button type="button" id="cookie-modal-accept-all" class="btn-gold px-5 py-2 rounded-full text-xs">Accept All</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      document.getElementById('cookie-modal-close')?.addEventListener('click', () => modal.remove());
      document.getElementById('cookie-save-sel')?.addEventListener('click', () => {
        this.saveConsent({
          preferences: document.getElementById('pref-preferences')?.checked,
          analytics: document.getElementById('pref-analytics')?.checked,
          marketing: document.getElementById('pref-marketing')?.checked,
        });
      });
      document.getElementById('cookie-modal-accept-all')?.addEventListener('click', () =>
        this.saveConsent({ preferences: true, analytics: true, marketing: true })
      );
    },

    // ── Celestial Starfield Animation Canvas ─────────────────────────────────
    initStarfield() {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      if (document.getElementById('celestial-canvas')) return;
      const canvas = document.createElement('canvas');
      canvas.id = 'celestial-canvas';
      document.body.prepend(canvas);
      const ctx = canvas.getContext('2d');
      let w = (canvas.width = window.innerWidth);
      let h = (canvas.height = window.innerHeight);

      window.addEventListener('resize', () => {
        w = canvas.width = window.innerWidth;
        h = canvas.height = window.innerHeight;
      });

      const stars = Array.from({ length: Math.min(85, Math.floor(w / 18)) }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: Math.random() * 1.65 + 0.35,
        vx: (Math.random() - 0.5) * 0.14,
        vy: -Math.random() * 0.18 - 0.04,
        alpha: Math.random() * 0.7 + 0.25,
        twinkle: Math.random() * 0.02 + 0.008,
        gold: Math.random() > 0.35,
      }));

      function frame() {
        ctx.clearRect(0, 0, w, h);
        for (const s of stars) {
          s.x += s.vx;
          s.y += s.vy;
          s.alpha += s.twinkle;
          if (s.alpha > 0.95 || s.alpha < 0.2) s.twinkle *= -1;
          if (s.y < -4) { s.y = h + 4; s.x = Math.random() * w; }
          if (s.x < -4) s.x = w + 4;
          if (s.x > w + 4) s.x = -4;

          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fillStyle = s.gold
            ? `rgba(248, 222, 138, ${s.alpha.toFixed(2)})`
            : `rgba(196, 165, 255, ${s.alpha.toFixed(2)})`;
          ctx.fill();
        }
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    },

    // ── Mouse-Reactive Card Aura Glow ────────────────────────────────────────
    initCardGlow() {
      document.addEventListener('pointermove', (e) => {
        const card = e.target.closest?.('.mystic-card');
        if (!card) return;
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${e.clientX - rect.left}px`);
        card.style.setProperty('--my', `${e.clientY - rect.top}px`);
      }, { passive: true });
    },

    // ── Scroll Reveal Observer ───────────────────────────────────────────────
    initReveals() {
      const obs = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('in-view');
              obs.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.12 }
      );
      document.querySelectorAll('.reveal').forEach((el) => obs.observe(el));
      this.revealObserver = obs;
    },

    observeNewReveals() {
      if (!this.revealObserver) return;
      document.querySelectorAll('.reveal:not(.in-view)').forEach((el) => this.revealObserver.observe(el));
    },

    // ── Product Card Template Helper ─────────────────────────────────────────
    productCardHtml(p) {
      const discountPct =
        p.compare_price && p.compare_price > p.price
          ? Math.round((1 - p.price / p.compare_price) * 100)
          : 0;
      const defaultVariant = p.category === 'rings' ? 'US Size 7' : '18-in Gold Chain';
      const safeJson = this.escapeHtml(
        JSON.stringify({
          id: p.id,
          slug: p.slug,
          name: p.name,
          price: p.price,
          image: p.image,
          category: p.category,
        })
      );
      const safeVariant = this.escapeHtml(defaultVariant);
      return `
        <article class="mystic-card tilt-card rounded-2xl flex flex-col h-full group reveal">
          <a href="/product.html?slug=${encodeURIComponent(p.slug)}" class="gem-frame aspect-square rounded-t-2xl block relative">
            <img src="${this.escapeHtml(p.image)}" alt="${this.escapeHtml(p.name)} — ${this.escapeHtml(p.gem_type)}" loading="lazy" onerror="FG.imgFallback(this)" class="w-full h-full object-cover" />
            <div class="absolute inset-0 bg-gradient-to-t from-[#0b0616]/90 via-transparent to-transparent"></div>
            <div class="absolute top-3 left-3 flex flex-wrap gap-1.5">
              ${p.badge ? `<span class="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-400 text-[#0b0616] shadow-lg">${this.escapeHtml(p.badge)}</span>` : ''}
              ${discountPct > 0 ? `<span class="px-2 py-1 rounded-full text-[10px] font-bold bg-purple-900/90 border border-amber-400/40 text-amber-200">-${discountPct}%</span>` : ''}
            </div>
            <span class="absolute bottom-3 left-3 text-[10px] uppercase tracking-[0.2em] text-amber-200/90 font-semibold">${this.escapeHtml(p.category === 'rings' ? 'Fortune Ring' : 'Sacred Locket')}</span>
          </a>
          <div class="p-5 flex-1 flex flex-col">
            <div class="flex items-center justify-between text-[11px] text-purple-200/70 mb-1.5">
              <span>${this.escapeHtml(p.gem_type)}</span>
              <span class="text-amber-300">★ ${Number(p.rating || 4.9).toFixed(1)}</span>
            </div>
            <a href="/product.html?slug=${encodeURIComponent(p.slug)}" class="font-display text-base font-semibold text-amber-50 group-hover:text-amber-300 transition leading-snug mb-2">
              ${this.escapeHtml(p.name)}
            </a>
            <p class="text-xs text-purple-200/75 line-clamp-2 leading-relaxed mb-4 flex-1">
              ${this.escapeHtml(p.short_desc)}
            </p>
            <div class="pt-3 border-t border-amber-400/15 flex items-center justify-between gap-2">
              <div>
                <div class="font-display text-lg font-bold text-amber-300">${this.formatMoney(p.price)}</div>
                ${p.compare_price ? `<div class="text-[11px] text-purple-300/55 line-through">${this.formatMoney(p.compare_price)}</div>` : ''}
              </div>
              <button type="button" data-product='${safeJson}' data-variant="${safeVariant}" onclick="FG.addToCart(JSON.parse(this.dataset.product), 1, this.dataset.variant)" class="btn-gold px-4 py-2 rounded-full text-xs">
                + Add
              </button>
            </div>
          </div>
        </article>
      `;
    },

    async init() {
      if (this.initialized) return;
      this.initialized = true;
      this.initStarfield();
      this.initCardGlow();
      this.renderHeader();
      this.renderFooter();
      this.renderCartDrawer();
      this.initReveals();
      await this.loadUser();
      this.updateHeaderAuth();
      await this.loadCart();
      this.renderCookieBanner();
      window.dispatchEvent(new CustomEvent('fg:ready'));
    },
  };

  document.addEventListener('DOMContentLoaded', () => {
    window.FG.init();
  });
})();
