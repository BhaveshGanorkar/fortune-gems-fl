require('dotenv').config();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const { initDb, run, get, all } = require('./src/db');
const {
  hashPasswordSHA1,
  verifyPasswordSHA1,
  createSessionToken,
  setSessionCookie,
  clearSessionCookie,
  attachUser,
  requireAuth,
  requireAdmin,
} = require('./src/auth');

const app = express();
const PORT = parseInt(process.env.PORT, 10) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

const PROMO_CODES = {
  CELESTIAL10: { percent: 10, label: '10% Celestial Welcome Discount' },
  FORTUNE15: { percent: 15, label: '15% Royal Prosperity Discount' },
  PEARL20: { percent: 20, label: '20% VIP Vault Discount' },
};

// Trust Render reverse proxy for HTTPS detection
app.set('trust proxy', 1);

app.use(compression());
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// Security & SEO-friendly headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  next();
});

app.use(attachUser);

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
function getSiteUrl(req) {
  const configured = process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL;
  if (configured) return configured.replace(/\/+$/, '');
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  return `${proto}://${req.get('host')}`;
}

function safeParseJson(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

function formatProduct(row) {
  if (!row) return null;
  return {
    ...row,
    gallery: safeParseJson(row.gallery_json, [row.image]),
    benefits: safeParseJson(row.benefits_json, []),
    properties: safeParseJson(row.properties_json, {}),
    featured: Boolean(row.featured),
    is_active: Boolean(row.is_active),
  };
}

function formatBlog(row, includeContent = true) {
  if (!row) return null;
  const out = {
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    cover_image: row.cover_image,
    author: row.author,
    category: row.category,
    tags: safeParseJson(row.tags_json, []),
    meta_title: row.meta_title,
    meta_description: row.meta_description,
    meta_keywords: row.meta_keywords,
    faq: safeParseJson(row.faq_json, []),
    read_time: row.read_time,
    published: Boolean(row.published),
    published_at: row.published_at,
  };
  if (includeContent) out.content_html = row.content_html;
  return out;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// ─────────────────────────────────────────────────────────────────────────────
// Dynamic SEO Routes: robots.txt & sitemap.xml
// ─────────────────────────────────────────────────────────────────────────────
app.get('/robots.txt', (req, res) => {
  const siteUrl = getSiteUrl(req);
  const content = [
    '# Fortune Gems (FL) — Robots.txt (Allow All Bots)',
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin.html',
    'Disallow: /api/admin/',
    '',
    'User-agent: Googlebot',
    'Allow: /',
    '',
    'User-agent: Bingbot',
    'Allow: /',
    '',
    `Sitemap: ${siteUrl}/sitemap.xml`,
    '',
  ].join('\n');
  res.type('text/plain').send(content);
});

app.get('/sitemap.xml', async (req, res) => {
  try {
    const siteUrl = getSiteUrl(req);
    const today = new Date().toISOString().split('T')[0];

    const staticPages = [
      { path: '/', priority: '1.0', changefreq: 'daily' },
      { path: '/shop.html', priority: '0.95', changefreq: 'daily' },
      { path: '/blogs.html', priority: '0.9', changefreq: 'weekly' },
      { path: '/about.html', priority: '0.75', changefreq: 'monthly' },
      { path: '/terms.html', priority: '0.4', changefreq: 'yearly' },
      { path: '/privacy.html', priority: '0.4', changefreq: 'yearly' },
      { path: '/cookies.html', priority: '0.4', changefreq: 'yearly' },
      { path: '/gdpr.html', priority: '0.4', changefreq: 'yearly' },
    ];

    const products = await all('SELECT slug, created_at FROM products WHERE is_active = 1');
    const blogs = await all('SELECT slug, published_at FROM blogs WHERE published = 1');

    const urls = [];

    for (const p of staticPages) {
      urls.push(`  <url>
    <loc>${escapeHtml(siteUrl + p.path)}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${p.changefreq}</changefreq>
    <priority>${p.priority}</priority>
  </url>`);
    }

    for (const prod of products) {
      const lastmod = (prod.created_at || today).slice(0, 10);
      urls.push(`  <url>
    <loc>${escapeHtml(`${siteUrl}/product.html?slug=${encodeURIComponent(prod.slug)}`)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.9</priority>
  </url>`);
    }

    for (const blog of blogs) {
      const lastmod = (blog.published_at || today).slice(0, 10);
      urls.push(`  <url>
    <loc>${escapeHtml(`${siteUrl}/blog.html?slug=${encodeURIComponent(blog.slug)}`)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.85</priority>
  </url>`);
    }

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>`;
    res.type('application/xml').send(xml);
  } catch (err) {
    console.error('Sitemap error:', err);
    res.status(500).type('text/plain').send('Error generating sitemap');
  }
});

// Server-side SEO meta injection for dynamic product & blog pages (great for Googlebot & Bingbot)
app.get('/product.html', async (req, res, next) => {
  try {
    const filePath = path.join(PUBLIC_DIR, 'product.html');
    const slug = String(req.query.slug || '').trim();
    if (!slug) return next();

    const prodRow = await get('SELECT * FROM products WHERE slug = ? AND is_active = 1', [slug]);
    if (!prodRow) return next();

    const prod = formatProduct(prodRow);
    const siteUrl = getSiteUrl(req);
    const canonical = `${siteUrl}/product.html?slug=${encodeURIComponent(prod.slug)}`;
    const htmlRaw = await fs.promises.readFile(filePath, 'utf8');

    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: prod.name,
      image: [prod.image.startsWith('http') ? prod.image : `${siteUrl}${prod.image}`],
      description: prod.short_desc,
      sku: prod.sku,
      brand: { '@type': 'Brand', name: 'Fortune Gems (FL)' },
      offers: {
        '@type': 'Offer',
        url: canonical,
        priceCurrency: 'USD',
        price: Number(prod.price).toFixed(2),
        availability:
          prod.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        itemCondition: 'https://schema.org/NewCondition',
      },
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: prod.rating || 4.9,
        reviewCount: Math.max(1, prod.review_count || 1),
      },
    };

    const metaBlock = `
  <title>${escapeHtml(prod.seo_title || `${prod.name} | Fortune Gems (FL)`)}</title>
  <meta name="description" content="${escapeHtml(prod.seo_description || prod.short_desc)}" />
  <meta name="keywords" content="${escapeHtml(prod.seo_keywords || `${prod.gem_type}, ${prod.category}, fortune gems`)}" />
  <link rel="canonical" href="${escapeHtml(canonical)}" />
  <meta property="og:title" content="${escapeHtml(prod.name)} | Fortune Gems (FL)" />
  <meta property="og:description" content="${escapeHtml(prod.short_desc)}" />
  <meta property="og:type" content="product" />
  <meta property="og:url" content="${escapeHtml(canonical)}" />
  <meta property="og:image" content="${escapeHtml(prod.image.startsWith('http') ? prod.image : siteUrl + prod.image)}" />
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>`;

    const injected = htmlRaw.replace('<!-- SEO_INJECT -->', metaBlock);
    res.type('html').send(injected);
  } catch (err) {
    console.error('SSR product SEO inject failed:', err);
    next();
  }
});

app.get('/blog.html', async (req, res, next) => {
  try {
    const filePath = path.join(PUBLIC_DIR, 'blog.html');
    const slug = String(req.query.slug || '').trim();
    if (!slug) return next();

    const row = await get('SELECT * FROM blogs WHERE slug = ? AND published = 1', [slug]);
    if (!row) return next();

    const blog = formatBlog(row);
    const siteUrl = getSiteUrl(req);
    const canonical = `${siteUrl}/blog.html?slug=${encodeURIComponent(blog.slug)}`;
    const htmlRaw = await fs.promises.readFile(filePath, 'utf8');

    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      headline: blog.title,
      description: blog.meta_description,
      image: blog.cover_image.startsWith('http')
        ? blog.cover_image
        : `${siteUrl}${blog.cover_image}`,
      author: { '@type': 'Person', name: blog.author },
      publisher: {
        '@type': 'Organization',
        name: 'Fortune Gems (FL)',
        logo: { '@type': 'ImageObject', url: `${siteUrl}/images/logo.svg` },
      },
      datePublished: blog.published_at,
      dateModified: blog.published_at,
      mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
    };

    const faqSchema =
      blog.faq && blog.faq.length
        ? {
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: blog.faq.map((item) => ({
              '@type': 'Question',
              name: item.q,
              acceptedAnswer: { '@type': 'Answer', text: item.a },
            })),
          }
        : null;

    const metaBlock = `
  <title>${escapeHtml(blog.meta_title)}</title>
  <meta name="description" content="${escapeHtml(blog.meta_description)}" />
  <meta name="keywords" content="${escapeHtml(blog.meta_keywords)}" />
  <link rel="canonical" href="${escapeHtml(canonical)}" />
  <meta property="og:title" content="${escapeHtml(blog.meta_title)}" />
  <meta property="og:description" content="${escapeHtml(blog.meta_description)}" />
  <meta property="og:type" content="article" />
  <meta property="og:url" content="${escapeHtml(canonical)}" />
  <meta property="og:image" content="${escapeHtml(blog.cover_image.startsWith('http') ? blog.cover_image : siteUrl + blog.cover_image)}" />
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
  ${faqSchema ? `<script type="application/ld+json">${JSON.stringify(faqSchema)}</script>` : ''}`;

    const injected = htmlRaw.replace('<!-- SEO_INJECT -->', metaBlock);
    res.type('html').send(injected);
  } catch (err) {
    console.error('SSR blog SEO inject failed:', err);
    next();
  }
});

// Serve static frontend files
app.use(express.static(PUBLIC_DIR, { maxAge: '1h', etag: true }));

// ─────────────────────────────────────────────────────────────────────────────
// Health Check (Render)
// ─────────────────────────────────────────────────────────────────────────────
app.get('/api/health', async (_req, res) => {
  try {
    await get('SELECT 1 AS ok');
    res.json({ status: 'ok', brand: 'Fortune Gems (FL)', timestamp: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Auth Routes (Actor 1: Customer & Actor 2: Admin — SHA1 password hashing)
// ─────────────────────────────────────────────────────────────────────────────
app.post('/api/auth/register', async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const contact = String(req.body.contact || '').trim();
    const address = String(req.body.address || '').trim();
    const password = String(req.body.password || '');

    if (!name || !email || !contact || !address || !password) {
      return res.status(400).json({
        error: 'All fields (Name, Email, Contact, Address, Password) are required.',
      });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }

    const existing = await get('SELECT id FROM users WHERE email = ?', [email]);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordSha1 = hashPasswordSHA1(password);
    const result = await run(
      `INSERT INTO users (name, email, contact, address, password_sha1, role)
       VALUES (?, ?, ?, ?, ?, 'user')`,
      [name, email, contact, address, passwordSha1]
    );

    const user = await get(
      'SELECT id, name, email, contact, address, role, created_at FROM users WHERE id = ?',
      [result.lastID]
    );
    const token = createSessionToken(user);
    setSessionCookie(res, token);

    res.status(201).json({
      message: 'Welcome to Fortune Gems (FL)! Your account has been created.',
      token,
      user,
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Registration failed. Please try again.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const userRow = await get('SELECT * FROM users WHERE email = ?', [email]);
    if (!userRow || !verifyPasswordSHA1(password, userRow.password_sha1)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const user = {
      id: userRow.id,
      name: userRow.name,
      email: userRow.email,
      contact: userRow.contact,
      address: userRow.address,
      role: userRow.role,
      created_at: userRow.created_at,
    };

    const token = createSessionToken(user);
    setSessionCookie(res, token);

    res.json({
      message: `Welcome back, ${user.name}!`,
      token,
      user,
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed. Please try again.' });
  }
});

app.post('/api/auth/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ message: 'Signed out successfully.' });
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  try {
    const user = await get(
      'SELECT id, name, email, contact, address, role, created_at FROM users WHERE id = ?',
      [req.user.sub]
    );
    if (!user) return res.status(404).json({ error: 'User not found.' });
    res.json({ user });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/auth/me', requireAuth, async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const contact = String(req.body.contact || '').trim();
    const address = String(req.body.address || '').trim();
    if (!name || !contact || !address) {
      return res.status(400).json({ error: 'Name, contact, and address are required.' });
    }
    await run('UPDATE users SET name = ?, contact = ?, address = ? WHERE id = ?', [
      name,
      contact,
      address,
      req.user.sub,
    ]);
    const user = await get(
      'SELECT id, name, email, contact, address, role, created_at FROM users WHERE id = ?',
      [req.user.sub]
    );
    res.json({ message: 'Profile updated successfully.', user });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Products & Reviews Routes
// ─────────────────────────────────────────────────────────────────────────────
app.get('/api/products', async (req, res) => {
  try {
    const {
      category,
      collection,
      gem_type,
      zodiac,
      search,
      featured,
      sort,
      minPrice,
      maxPrice,
    } = req.query;

    const where = ['is_active = 1'];
    const params = [];

    if (category && ['lockets', 'rings'].includes(String(category).toLowerCase())) {
      where.push('category = ?');
      params.push(String(category).toLowerCase());
    }
    if (collection) {
      where.push('LOWER(collection) = LOWER(?)');
      params.push(String(collection));
    }
    if (gem_type) {
      where.push('LOWER(gem_type) LIKE LOWER(?)');
      params.push(`%${gem_type}%`);
    }
    if (zodiac) {
      where.push("(LOWER(zodiac_signs) LIKE LOWER(?) OR zodiac_signs = 'All Signs')");
      params.push(`%${zodiac}%`);
    }
    if (featured === '1' || featured === 'true') {
      where.push('featured = 1');
    }
    if (search) {
      const q = `%${String(search).trim()}%`;
      where.push(
        '(name LIKE ? OR gem_type LIKE ? OR collection LIKE ? OR short_desc LIKE ? OR zodiac_signs LIKE ?)'
      );
      params.push(q, q, q, q, q);
    }
    if (minPrice !== undefined && minPrice !== '') {
      where.push('price >= ?');
      params.push(Number(minPrice));
    }
    if (maxPrice !== undefined && maxPrice !== '') {
      where.push('price <= ?');
      params.push(Number(maxPrice));
    }

    let orderBy = 'featured DESC, id ASC';
    switch (sort) {
      case 'price_asc':
        orderBy = 'price ASC';
        break;
      case 'price_desc':
        orderBy = 'price DESC';
        break;
      case 'rating':
        orderBy = 'rating DESC, review_count DESC';
        break;
      case 'newest':
        orderBy = 'id DESC';
        break;
      default:
        break;
    }

    const rows = await all(
      `SELECT * FROM products WHERE ${where.join(' AND ')} ORDER BY ${orderBy}`,
      params
    );
    res.json({ products: rows.map(formatProduct) });
  } catch (err) {
    console.error('Products list error:', err);
    res.status(500).json({ error: 'Unable to load products.' });
  }
});

app.get('/api/products/:slugOrId', async (req, res) => {
  try {
    const key = String(req.params.slugOrId).trim();
    const isId = /^\d+$/.test(key);
    const row = isId
      ? await get('SELECT * FROM products WHERE id = ? AND is_active = 1', [Number(key)])
      : await get('SELECT * FROM products WHERE slug = ? AND is_active = 1', [key]);

    if (!row) return res.status(404).json({ error: 'Gemstone treasure not found.' });

    const reviews = await all(
      'SELECT * FROM reviews WHERE product_id = ? ORDER BY id DESC',
      [row.id]
    );
    const related = await all(
      'SELECT * FROM products WHERE is_active = 1 AND id != ? AND (category = ? OR collection = ?) ORDER BY featured DESC LIMIT 4',
      [row.id, row.category, row.collection]
    );

    res.json({
      product: formatProduct(row),
      reviews,
      related: related.map(formatProduct),
    });
  } catch (err) {
    console.error('Product detail error:', err);
    res.status(500).json({ error: 'Unable to load product details.' });
  }
});

app.post('/api/products/:id/reviews', async (req, res) => {
  try {
    const productId = parseInt(req.params.id, 10);
    const prod = await get('SELECT id FROM products WHERE id = ?', [productId]);
    if (!prod) return res.status(404).json({ error: 'Product not found.' });

    const authorName = String(req.body.author_name || (req.user && req.user.name) || '').trim();
    const authorLocation = String(req.body.author_location || '').trim();
    const rating = Math.min(5, Math.max(1, parseInt(req.body.rating, 10) || 5));
    const title = String(req.body.title || '').trim();
    const comment = String(req.body.comment || '').trim();

    if (!authorName || !comment) {
      return res.status(400).json({ error: 'Name and review comment are required.' });
    }

    const result = await run(
      `INSERT INTO reviews (product_id, user_id, author_name, author_location, rating, title, comment, verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        productId,
        req.user ? req.user.sub : null,
        authorName,
        authorLocation,
        rating,
        title,
        comment,
        req.user ? 1 : 0,
      ]
    );

    const stat = await get(
      'SELECT COUNT(*) AS cnt, AVG(rating) AS avgRating FROM reviews WHERE product_id = ?',
      [productId]
    );
    await run('UPDATE products SET rating = ?, review_count = ? WHERE id = ?', [
      Math.round((stat.avgRating || 5) * 10) / 10,
      stat.cnt || 1,
      productId,
    ]);

    const review = await get('SELECT * FROM reviews WHERE id = ?', [result.lastID]);
    res.status(201).json({ message: 'Thank you for sharing your luminous experience!', review });
  } catch (err) {
    console.error('Review post error:', err);
    res.status(500).json({ error: 'Could not save review.' });
  }
});

app.get('/api/reviews/featured', async (_req, res) => {
  try {
    const reviews = await all(
      `SELECT r.*, p.name AS product_name, p.slug AS product_slug, p.image AS product_image
       FROM reviews r
       JOIN products p ON p.id = r.product_id
       WHERE r.rating >= 4
       ORDER BY r.id ASC
       LIMIT 6`
    );
    res.json({ reviews });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Cart Routes (Authenticated server-side persistence)
// ─────────────────────────────────────────────────────────────────────────────
app.get('/api/cart', requireAuth, async (req, res) => {
  try {
    const items = await all(
      `SELECT c.id, c.product_id, c.quantity, c.variant,
              p.name, p.slug, p.price, p.compare_price, p.image, p.category, p.stock
       FROM cart_items c
       JOIN products p ON p.id = c.product_id
       WHERE c.user_id = ?
       ORDER BY c.id DESC`,
      [req.user.sub]
    );
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/cart', requireAuth, async (req, res) => {
  try {
    const productId = parseInt(req.body.product_id, 10);
    const quantity = Math.max(1, parseInt(req.body.quantity, 10) || 1);
    const variant = String(req.body.variant || 'Standard').trim();

    const prod = await get('SELECT id, stock FROM products WHERE id = ? AND is_active = 1', [
      productId,
    ]);
    if (!prod) return res.status(404).json({ error: 'Product not found.' });

    const existing = await get(
      'SELECT id, quantity FROM cart_items WHERE user_id = ? AND product_id = ? AND variant = ?',
      [req.user.sub, productId, variant]
    );
    if (existing) {
      const nextQty = Math.min(Math.max(1, prod.stock), existing.quantity + quantity);
      await run('UPDATE cart_items SET quantity = ? WHERE id = ?', [nextQty, existing.id]);
    } else {
      await run(
        'INSERT INTO cart_items (user_id, product_id, quantity, variant) VALUES (?, ?, ?, ?)',
        [req.user.sub, productId, Math.min(Math.max(1, prod.stock), quantity), variant]
      );
    }
    res.json({ message: 'Added to your sanctuary bag.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/cart/sync', requireAuth, async (req, res) => {
  try {
    const localItems = Array.isArray(req.body.items) ? req.body.items : [];
    for (const item of localItems) {
      const productId = parseInt(item.product_id, 10);
      const quantity = Math.max(1, parseInt(item.quantity, 10) || 1);
      const variant = String(item.variant || 'Standard').trim();
      if (!productId) continue;

      const prod = await get('SELECT id, stock FROM products WHERE id = ? AND is_active = 1', [
        productId,
      ]);
      if (!prod) continue;

      const existing = await get(
        'SELECT id, quantity FROM cart_items WHERE user_id = ? AND product_id = ? AND variant = ?',
        [req.user.sub, productId, variant]
      );
      if (existing) {
        await run('UPDATE cart_items SET quantity = ? WHERE id = ?', [
          Math.min(Math.max(1, prod.stock), existing.quantity + quantity),
          existing.id,
        ]);
      } else {
        await run(
          'INSERT INTO cart_items (user_id, product_id, quantity, variant) VALUES (?, ?, ?, ?)',
          [req.user.sub, productId, Math.min(Math.max(1, prod.stock), quantity), variant]
        );
      }
    }
    const items = await all(
      `SELECT c.id, c.product_id, c.quantity, c.variant,
              p.name, p.slug, p.price, p.compare_price, p.image, p.category, p.stock
       FROM cart_items c
       JOIN products p ON p.id = c.product_id
       WHERE c.user_id = ?`,
      [req.user.sub]
    );
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/cart/:id', requireAuth, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const quantity = parseInt(req.body.quantity, 10);
    if (quantity <= 0) {
      await run('DELETE FROM cart_items WHERE id = ? AND user_id = ?', [id, req.user.sub]);
    } else {
      await run('UPDATE cart_items SET quantity = ? WHERE id = ? AND user_id = ?', [
        quantity,
        id,
        req.user.sub,
      ]);
    }
    res.json({ message: 'Bag updated.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/cart/:id', requireAuth, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    await run('DELETE FROM cart_items WHERE id = ? AND user_id = ?', [id, req.user.sub]);
    res.json({ message: 'Item removed from bag.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Orders & Checkout Routes
// ─────────────────────────────────────────────────────────────────────────────
app.post('/api/promo/validate', (req, res) => {
  const code = String(req.body.code || '').trim().toUpperCase();
  const promo = PROMO_CODES[code];
  if (!promo) return res.status(404).json({ error: 'Promo code is invalid or expired.' });
  res.json({ valid: true, code, ...promo });
});

app.post('/api/orders', async (req, res) => {
  try {
    const customerName = String(req.body.customer_name || '').trim();
    const customerEmail = String(req.body.customer_email || '').trim().toLowerCase();
    const customerContact = String(req.body.customer_contact || '').trim();
    const shippingAddress = String(req.body.shipping_address || '').trim();
    const paymentMethod = String(req.body.payment_method || 'Card (Demo)').trim();
    const promoCode = String(req.body.promo_code || '').trim().toUpperCase();
    const notes = String(req.body.notes || '').trim();
    const itemsInput = Array.isArray(req.body.items) ? req.body.items : [];

    if (!customerName || !customerEmail || !customerContact || !shippingAddress) {
      return res.status(400).json({
        error: 'Name, email, contact number, and shipping address are required.',
      });
    }
    if (!itemsInput.length) {
      return res.status(400).json({ error: 'Your shopping bag is empty.' });
    }

    const lineItems = [];
    let subtotal = 0;

    for (const item of itemsInput) {
      const productId = parseInt(item.product_id, 10);
      const qty = Math.max(1, parseInt(item.quantity, 10) || 1);
      const variant = String(item.variant || 'Standard').trim();

      const prod = await get(
        'SELECT id, name, image, price, stock FROM products WHERE id = ? AND is_active = 1',
        [productId]
      );
      if (!prod) continue;
      const lineTotal = prod.price * qty;
      subtotal += lineTotal;
      lineItems.push({
        product_id: prod.id,
        product_name: prod.name,
        product_image: prod.image,
        unit_price: prod.price,
        quantity: qty,
        variant,
        line_total: lineTotal,
      });
    }

    if (!lineItems.length) {
      return res.status(400).json({ error: 'No valid items found for checkout.' });
    }

    const shippingFee = subtotal >= 250 ? 0 : 18;
    const promo = PROMO_CODES[promoCode];
    const discount = promo ? Math.round(subtotal * (promo.percent / 100) * 100) / 100 : 0;
    const total = Math.max(0, Math.round((subtotal + shippingFee - discount) * 100) / 100);
    const orderNumber = `FL-${new Date().getFullYear()}-${crypto.randomInt(10000, 99999)}`;

    const orderRes = await run(
      `INSERT INTO orders (
        order_number, user_id, customer_name, customer_email, customer_contact,
        shipping_address, payment_method, subtotal, shipping_fee, discount, total, promo_code, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)`,
      [
        orderNumber,
        req.user ? req.user.sub : null,
        customerName,
        customerEmail,
        customerContact,
        shippingAddress,
        paymentMethod,
        Math.round(subtotal * 100) / 100,
        shippingFee,
        discount,
        total,
        promo ? promoCode : '',
        notes,
      ]
    );

    for (const li of lineItems) {
      await run(
        `INSERT INTO order_items (order_id, product_id, product_name, product_image, unit_price, quantity, variant, line_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderRes.lastID,
          li.product_id,
          li.product_name,
          li.product_image,
          li.unit_price,
          li.quantity,
          li.variant,
          li.line_total,
        ]
      );
      await run('UPDATE products SET stock = MAX(0, stock - ?) WHERE id = ?', [
        li.quantity,
        li.product_id,
      ]);
    }

    if (req.user) {
      await run('DELETE FROM cart_items WHERE user_id = ?', [req.user.sub]);
    }

    res.status(201).json({
      message: 'Your celestial order has been sealed!',
      order: {
        id: orderRes.lastID,
        order_number: orderNumber,
        subtotal: Math.round(subtotal * 100) / 100,
        shipping_fee: shippingFee,
        discount,
        total,
        status: 'Pending',
        items: lineItems,
      },
    });
  } catch (err) {
    console.error('Order create error:', err);
    res.status(500).json({ error: 'Unable to complete your order. Please try again.' });
  }
});

app.get('/api/orders/my', requireAuth, async (req, res) => {
  try {
    const orders = await all(
      'SELECT * FROM orders WHERE user_id = ? OR LOWER(customer_email) = LOWER(?) ORDER BY id DESC',
      [req.user.sub, req.user.email]
    );
    const enriched = await Promise.all(
      orders.map(async (o) => {
        const items = await all('SELECT * FROM order_items WHERE order_id = ?', [o.id]);
        return { ...o, items };
      })
    );
    res.json({ orders: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/orders/:orderNumber', async (req, res) => {
  try {
    const order = await get('SELECT * FROM orders WHERE order_number = ?', [
      String(req.params.orderNumber).trim(),
    ]);
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    const items = await all('SELECT * FROM order_items WHERE order_id = ?', [order.id]);
    res.json({ order: { ...order, items } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Blogs Routes
// ─────────────────────────────────────────────────────────────────────────────
app.get('/api/blogs', async (req, res) => {
  try {
    const { category, search, limit } = req.query;
    const where = ['published = 1'];
    const params = [];

    if (category && category !== 'All') {
      where.push('LOWER(category) = LOWER(?)');
      params.push(String(category));
    }
    if (search) {
      const q = `%${String(search).trim()}%`;
      where.push('(title LIKE ? OR excerpt LIKE ? OR tags_json LIKE ? OR meta_keywords LIKE ?)');
      params.push(q, q, q, q);
    }

    const lim = limit ? `LIMIT ${Math.min(50, Math.max(1, parseInt(limit, 10) || 10))}` : '';
    const rows = await all(
      `SELECT * FROM blogs WHERE ${where.join(' AND ')} ORDER BY published_at DESC, id DESC ${lim}`,
      params
    );
    res.json({ blogs: rows.map((r) => formatBlog(r, false)) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/blogs/:slug', async (req, res) => {
  try {
    const row = await get('SELECT * FROM blogs WHERE slug = ? AND published = 1', [
      String(req.params.slug).trim(),
    ]);
    if (!row) return res.status(404).json({ error: 'Article not found.' });

    const related = await all(
      'SELECT * FROM blogs WHERE published = 1 AND id != ? ORDER BY published_at DESC LIMIT 3',
      [row.id]
    );
    res.json({
      blog: formatBlog(row, true),
      related: related.map((r) => formatBlog(r, false)),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Newsletter, Contact & GDPR Compliance Routes
// ─────────────────────────────────────────────────────────────────────────────
app.post('/api/newsletter', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    const exists = await get('SELECT id FROM newsletter_subscribers WHERE email = ?', [email]);
    if (exists) {
      return res.json({ message: 'You are already part of the Celestial Inner Circle.' });
    }
    await run('INSERT INTO newsletter_subscribers (email) VALUES (?)', [email]);
    res.status(201).json({
      message: 'Welcome to the Inner Circle! Use code CELESTIAL10 for 10% off your first treasure.',
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/contact', async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim();
    const subject = String(req.body.subject || 'General Inquiry').trim();
    const message = String(req.body.message || '').trim();

    if (!name || !email || !message) {
      return res.status(400).json({ error: 'Name, email, and message are required.' });
    }
    await run(
      'INSERT INTO contact_messages (name, email, subject, message) VALUES (?, ?, ?, ?)',
      [name, email, subject, message]
    );
    res.status(201).json({
      message: 'Your message has reached the Fortune Gems (FL) concierge. We reply within 24 hours.',
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/consent', async (req, res) => {
  try {
    const consentId =
      String(req.body.consent_id || '').trim() || `flc_${crypto.randomBytes(12).toString('hex')}`;
    const preferences = req.body.preferences ? 1 : 0;
    const analytics = req.body.analytics ? 1 : 0;
    const marketing = req.body.marketing ? 1 : 0;
    const ua = String(req.headers['user-agent'] || '').slice(0, 240);

    const existing = await get('SELECT id FROM cookie_consents WHERE consent_id = ?', [consentId]);
    if (existing) {
      await run(
        `UPDATE cookie_consents
         SET preferences = ?, analytics = ?, marketing = ?, user_agent = ?, updated_at = datetime('now')
         WHERE consent_id = ?`,
        [preferences, analytics, marketing, ua, consentId]
      );
    } else {
      await run(
        `INSERT INTO cookie_consents (consent_id, necessary, preferences, analytics, marketing, user_agent)
         VALUES (?, 1, ?, ?, ?, ?)`,
        [consentId, preferences, analytics, marketing, ua]
      );
    }

    res.json({
      message: 'Cookie preferences recorded securely.',
      consent_id: consentId,
      preferences: { necessary: true, preferences: Boolean(preferences), analytics: Boolean(analytics), marketing: Boolean(marketing) },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GDPR Right to Data Portability (Article 20)
app.get('/api/user/export', requireAuth, async (req, res) => {
  try {
    const user = await get(
      'SELECT id, name, email, contact, address, role, created_at FROM users WHERE id = ?',
      [req.user.sub]
    );
    const orders = await all('SELECT * FROM orders WHERE user_id = ?', [req.user.sub]);
    const reviews = await all('SELECT * FROM reviews WHERE user_id = ?', [req.user.sub]);
    const payload = {
      exported_at: new Date().toISOString(),
      controller: 'Fortune Gems (FL)',
      gdpr_article: 'Article 15 & Article 20 — Right of Access & Data Portability',
      profile: user,
      orders,
      reviews,
    };
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="fortune-gems-my-data-${req.user.sub}.json"`
    );
    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GDPR Right to Erasure (Article 17)
app.delete('/api/user/delete', requireAuth, async (req, res) => {
  try {
    if (req.user.role === 'admin') {
      return res.status(400).json({ error: 'Administrator accounts cannot be self-deleted.' });
    }
    await run(
      `UPDATE orders SET customer_name = 'Erased User', customer_email = 'erased@gdpr.local', customer_contact = 'REDACTED', shipping_address = 'REDACTED' WHERE user_id = ?`,
      [req.user.sub]
    );
    await run('DELETE FROM users WHERE id = ?', [req.user.sub]);
    clearSessionCookie(res);
    res.json({ message: 'Your account and personal data have been permanently erased per GDPR Article 17.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Admin Routes (requireAdmin — admin@gmail.com / admin123)
// ─────────────────────────────────────────────────────────────────────────────
app.get('/api/admin/stats', requireAdmin, async (_req, res) => {
  try {
    const revRow = await get(
      `SELECT COALESCE(SUM(total), 0) AS revenue, COUNT(*) AS orders FROM orders WHERE status != 'Cancelled'`
    );
    const prodRow = await get('SELECT COUNT(*) AS count FROM products WHERE is_active = 1');
    const userRow = await get(`SELECT COUNT(*) AS count FROM users WHERE role = 'user'`);
    const blogRow = await get('SELECT COUNT(*) AS count FROM blogs WHERE published = 1');
    const lowStock = await all(
      'SELECT id, name, sku, stock, category FROM products WHERE is_active = 1 AND stock <= 8 ORDER BY stock ASC LIMIT 6'
    );
    const recentOrders = await all(
      'SELECT id, order_number, customer_name, total, status, created_at FROM orders ORDER BY id DESC LIMIT 6'
    );
    const statusBreakdown = await all(
      'SELECT status, COUNT(*) AS count FROM orders GROUP BY status'
    );

    res.json({
      revenue: Math.round((revRow.revenue || 0) * 100) / 100,
      orders: revRow.orders || 0,
      products: prodRow.count || 0,
      customers: userRow.count || 0,
      blogs: blogRow.count || 0,
      lowStock,
      recentOrders,
      statusBreakdown,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/products', requireAdmin, async (_req, res) => {
  try {
    const rows = await all('SELECT * FROM products ORDER BY id DESC');
    res.json({ products: rows.map(formatProduct) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/products', requireAdmin, async (req, res) => {
  try {
    const b = req.body;
    const name = String(b.name || '').trim();
    const category = b.category === 'rings' ? 'rings' : 'lockets';
    if (!name) return res.status(400).json({ error: 'Product name is required.' });

    const slug = slugify(b.slug || name) + '-' + crypto.randomInt(100, 999);
    const sku = String(b.sku || `FL-${category === 'rings' ? 'RNG' : 'LCK'}-${crypto.randomInt(1000, 9999)}`).trim();
    const benefits = Array.isArray(b.benefits)
      ? b.benefits
      : String(b.benefits || '')
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean);
    const properties = typeof b.properties === 'object' && b.properties !== null ? b.properties : {};

    const result = await run(
      `INSERT INTO products (
        slug, name, category, collection, gem_type, zodiac_signs, price, compare_price,
        stock, sku, image, gallery_json, badge, short_desc, full_desc,
        traditional_significance, benefits_json, origin, properties_json, recommended_usage,
        seo_title, seo_description, seo_keywords, featured, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        slug,
        name,
        category,
        String(b.collection || 'Signature Treasures').trim(),
        String(b.gem_type || 'Natural Gemstone').trim(),
        String(b.zodiac_signs || 'All Signs').trim(),
        Number(b.price) || 199,
        b.compare_price ? Number(b.compare_price) : null,
        parseInt(b.stock, 10) || 10,
        sku,
        String(b.image || '/images/pearl-locket.jpg').trim(),
        JSON.stringify([String(b.image || '/images/pearl-locket.jpg').trim()]),
        String(b.badge || '').trim(),
        String(b.short_desc || '').trim(),
        String(b.full_desc || b.short_desc || '').trim(),
        String(b.traditional_significance || 'Revered across ancient traditions for fortune and harmony.').trim(),
        JSON.stringify(benefits),
        String(b.origin || 'Ethically Sourced').trim(),
        JSON.stringify(properties),
        String(b.recommended_usage || 'Wear with clear positive intention and cleanse monthly under moonlight.').trim(),
        String(b.seo_title || `${name} | Fortune Gems (FL)`).trim(),
        String(b.seo_description || b.short_desc || '').trim(),
        String(b.seo_keywords || `${name}, ${b.gem_type}, fortune gems`).trim(),
        b.featured ? 1 : 0,
      ]
    );

    const created = await get('SELECT * FROM products WHERE id = ?', [result.lastID]);
    res.status(201).json({ message: 'Treasure added to catalog.', product: formatProduct(created) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/products/:id', requireAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = await get('SELECT * FROM products WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Product not found.' });

    const b = req.body;
    const benefits = Array.isArray(b.benefits)
      ? JSON.stringify(b.benefits)
      : b.benefits !== undefined
      ? JSON.stringify(
          String(b.benefits)
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean)
        )
      : existing.benefits_json;

    await run(
      `UPDATE products SET
        name = ?, category = ?, collection = ?, gem_type = ?, zodiac_signs = ?,
        price = ?, compare_price = ?, stock = ?, image = ?, badge = ?,
        short_desc = ?, full_desc = ?, traditional_significance = ?,
        benefits_json = ?, origin = ?, recommended_usage = ?, featured = ?, is_active = ?
       WHERE id = ?`,
      [
        b.name !== undefined ? String(b.name).trim() : existing.name,
        b.category === 'rings' ? 'rings' : b.category === 'lockets' ? 'lockets' : existing.category,
        b.collection !== undefined ? String(b.collection).trim() : existing.collection,
        b.gem_type !== undefined ? String(b.gem_type).trim() : existing.gem_type,
        b.zodiac_signs !== undefined ? String(b.zodiac_signs).trim() : existing.zodiac_signs,
        b.price !== undefined ? Number(b.price) : existing.price,
        b.compare_price !== undefined && b.compare_price !== '' ? Number(b.compare_price) : existing.compare_price,
        b.stock !== undefined ? parseInt(b.stock, 10) : existing.stock,
        b.image !== undefined ? String(b.image).trim() : existing.image,
        b.badge !== undefined ? String(b.badge).trim() : existing.badge,
        b.short_desc !== undefined ? String(b.short_desc).trim() : existing.short_desc,
        b.full_desc !== undefined ? String(b.full_desc).trim() : existing.full_desc,
        b.traditional_significance !== undefined
          ? String(b.traditional_significance).trim()
          : existing.traditional_significance,
        benefits,
        b.origin !== undefined ? String(b.origin).trim() : existing.origin,
        b.recommended_usage !== undefined ? String(b.recommended_usage).trim() : existing.recommended_usage,
        b.featured !== undefined ? (b.featured ? 1 : 0) : existing.featured,
        b.is_active !== undefined ? (b.is_active ? 1 : 0) : existing.is_active,
        id,
      ]
    );
    const updated = await get('SELECT * FROM products WHERE id = ?', [id]);
    res.json({ message: 'Product updated.', product: formatProduct(updated) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/products/:id', requireAdmin, async (req, res) => {
  try {
    await run('DELETE FROM products WHERE id = ?', [parseInt(req.params.id, 10)]);
    res.json({ message: 'Product permanently removed.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/orders', requireAdmin, async (_req, res) => {
  try {
    const orders = await all('SELECT * FROM orders ORDER BY id DESC');
    const enriched = await Promise.all(
      orders.map(async (o) => {
        const items = await all('SELECT * FROM order_items WHERE order_id = ?', [o.id]);
        return { ...o, items };
      })
    );
    res.json({ orders: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/orders/:id/status', requireAdmin, async (req, res) => {
  try {
    const allowed = ['Pending', 'Confirmed', 'Blessed & Packed', 'Shipped', 'Delivered', 'Cancelled'];
    const status = String(req.body.status || '').trim();
    if (!allowed.includes(status)) {
      return res.status(400).json({ error: 'Invalid order status.' });
    }
    await run('UPDATE orders SET status = ? WHERE id = ?', [status, parseInt(req.params.id, 10)]);
    res.json({ message: `Order status updated to "${status}".` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/users', requireAdmin, async (_req, res) => {
  try {
    const users = await all(
      `SELECT id, name, email, contact, address, role, created_at FROM users ORDER BY id DESC`
    );
    res.json({ users });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/blogs', requireAdmin, async (_req, res) => {
  try {
    const rows = await all('SELECT * FROM blogs ORDER BY published_at DESC, id DESC');
    res.json({ blogs: rows.map((r) => formatBlog(r, true)) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/blogs', requireAdmin, async (req, res) => {
  try {
    const b = req.body;
    const title = String(b.title || '').trim();
    if (!title) return res.status(400).json({ error: 'Blog title is required.' });
    const slug = slugify(b.slug || title);
    const today = new Date().toISOString().slice(0, 10);

    const resDb = await run(
      `INSERT INTO blogs (
        slug, title, excerpt, content_html, cover_image, author, category, tags_json,
        meta_title, meta_description, meta_keywords, faq_json, read_time, published, published_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, 1, ?)`,
      [
        slug,
        title,
        String(b.excerpt || '').trim(),
        String(b.content_html || '').trim(),
        String(b.cover_image || '/images/hero-banner.jpg').trim(),
        String(b.author || 'Fortune Gems Editorial').trim(),
        String(b.category || 'Gemstone Wisdom').trim(),
        JSON.stringify(
          String(b.tags || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        ),
        String(b.meta_title || `${title} | Fortune Gems (FL)`).trim(),
        String(b.meta_description || b.excerpt || '').trim(),
        String(b.meta_keywords || 'fortune gems, gemstones, natural pearls').trim(),
        String(b.read_time || '5 min read').trim(),
        today,
      ]
    );
    const created = await get('SELECT * FROM blogs WHERE id = ?', [resDb.lastID]);
    res.status(201).json({ message: 'Blog article published!', blog: formatBlog(created, true) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/blogs/:id', requireAdmin, async (req, res) => {
  try {
    await run('DELETE FROM blogs WHERE id = ?', [parseInt(req.params.id, 10)]);
    res.json({ message: 'Article deleted.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/messages', requireAdmin, async (_req, res) => {
  try {
    const messages = await all('SELECT * FROM contact_messages ORDER BY id DESC');
    res.json({ messages });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/reviews', requireAdmin, async (_req, res) => {
  try {
    const reviews = await all(
      `SELECT r.*, p.name AS product_name FROM reviews r JOIN products p ON p.id = r.product_id ORDER BY r.id DESC`
    );
    res.json({ reviews });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/reviews/:id', requireAdmin, async (req, res) => {
  try {
    await run('DELETE FROM reviews WHERE id = ?', [parseInt(req.params.id, 10)]);
    res.json({ message: 'Review removed.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/newsletter', requireAdmin, async (_req, res) => {
  try {
    const subscribers = await all('SELECT * FROM newsletter_subscribers ORDER BY id DESC');
    res.json({ subscribers });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Fallback 404 handler for API routes
app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Global error handler
app.use((err, _req, res, _next) => {
  console.error('Server Error:', err);
  res.status(500).json({ error: 'Unexpected server error.' });
});

// Boot server after SQLite initialization & seeding
initDb()
  .then(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`✦ Fortune Gems (FL) running on http://localhost:${PORT}`);
      console.log(`✦ Default Admin Login: admin@gmail.com / admin123`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialize SQLite database:', err);
    process.exit(1);
  });
