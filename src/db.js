const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const { hashPasswordSHA1 } = require('./auth');
const { seedProducts, seedBlogs, seedReviews } = require('./seedData');

const dbPath = path.resolve(
  process.env.DB_PATH || path.join(__dirname, '..', 'data', 'fortune_gems.db')
);

let db = null;

function ensureDir(filePath) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    ensureDir(dbPath);
    const instance = new sqlite3.Database(dbPath, (err) => {
      if (err) return reject(err);
      instance.run('PRAGMA foreign_keys = ON');
      instance.run('PRAGMA journal_mode = WAL');
      resolve(instance);
    });
  });
}

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function onRun(err) {
      if (err) return reject(err);
      resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) return reject(err);
      resolve(row || null);
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      resolve(rows || []);
    });
  });
}

async function createSchema() {
  await run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      contact TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      password_sha1 TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user', 'admin')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('lockets', 'rings')),
      collection TEXT NOT NULL DEFAULT 'Signature Treasures',
      gem_type TEXT NOT NULL,
      zodiac_signs TEXT NOT NULL DEFAULT 'All Signs',
      price REAL NOT NULL,
      compare_price REAL,
      stock INTEGER NOT NULL DEFAULT 10,
      sku TEXT NOT NULL UNIQUE,
      image TEXT NOT NULL,
      gallery_json TEXT NOT NULL DEFAULT '[]',
      badge TEXT DEFAULT '',
      rating REAL NOT NULL DEFAULT 4.9,
      review_count INTEGER NOT NULL DEFAULT 0,
      short_desc TEXT NOT NULL,
      full_desc TEXT NOT NULL,
      traditional_significance TEXT NOT NULL,
      benefits_json TEXT NOT NULL DEFAULT '[]',
      origin TEXT NOT NULL,
      properties_json TEXT NOT NULL DEFAULT '{}',
      recommended_usage TEXT NOT NULL,
      seo_title TEXT DEFAULT '',
      seo_description TEXT DEFAULT '',
      seo_keywords TEXT DEFAULT '',
      featured INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      user_id INTEGER,
      author_name TEXT NOT NULL,
      author_location TEXT NOT NULL DEFAULT '',
      rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      title TEXT NOT NULL DEFAULT '',
      comment TEXT NOT NULL,
      verified INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS cart_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity > 0),
      variant TEXT NOT NULL DEFAULT 'Standard',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, product_id, variant),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT NOT NULL UNIQUE,
      user_id INTEGER,
      customer_name TEXT NOT NULL,
      customer_email TEXT NOT NULL,
      customer_contact TEXT NOT NULL,
      shipping_address TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'Cash on Delivery',
      subtotal REAL NOT NULL,
      shipping_fee REAL NOT NULL DEFAULT 0,
      discount REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL,
      promo_code TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending', 'Confirmed', 'Blessed & Packed', 'Shipped', 'Delivered', 'Cancelled')),
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_id INTEGER,
      product_name TEXT NOT NULL,
      product_image TEXT NOT NULL,
      unit_price REAL NOT NULL,
      quantity INTEGER NOT NULL,
      variant TEXT NOT NULL DEFAULT 'Standard',
      line_total REAL NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS blogs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      excerpt TEXT NOT NULL,
      content_html TEXT NOT NULL,
      cover_image TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT 'Aria Celestial, Chief Gemologist',
      category TEXT NOT NULL DEFAULT 'Gemstone Wisdom',
      tags_json TEXT NOT NULL DEFAULT '[]',
      meta_title TEXT NOT NULL,
      meta_description TEXT NOT NULL,
      meta_keywords TEXT NOT NULL,
      faq_json TEXT NOT NULL DEFAULT '[]',
      read_time TEXT NOT NULL DEFAULT '6 min read',
      published INTEGER NOT NULL DEFAULT 1,
      published_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS newsletter_subscribers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS contact_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT 'General Inquiry',
      message TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS cookie_consents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      consent_id TEXT NOT NULL UNIQUE,
      necessary INTEGER NOT NULL DEFAULT 1,
      preferences INTEGER NOT NULL DEFAULT 0,
      analytics INTEGER NOT NULL DEFAULT 0,
      marketing INTEGER NOT NULL DEFAULT 0,
      user_agent TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
}

async function seedDatabase() {
  // 1. Seed default Admin account (admin@gmail.com / admin123)
  const adminExisting = await get('SELECT id FROM users WHERE email = ?', ['admin@gmail.com']);
  if (!adminExisting) {
    await run(
      `INSERT INTO users (name, email, contact, address, password_sha1, role)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        'Fortune Gems Sovereign Admin',
        'admin@gmail.com',
        '+1-800-555-0199',
        'FL Sanctum Tower, 777 Celestial Avenue, New York, NY 10001',
        hashPasswordSHA1('admin123'),
        'admin',
      ]
    );
  }

  // 2. Seed one demo customer account
  const demoExisting = await get('SELECT id FROM users WHERE email = ?', ['elara.vance@example.com']);
  let demoUserId = demoExisting ? demoExisting.id : null;
  if (!demoExisting) {
    const res = await run(
      `INSERT INTO users (name, email, contact, address, password_sha1, role)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        'Elara Vance',
        'elara.vance@example.com',
        '+1-212-555-0148',
        '42 Moonstone Crescent, Suite 8B, Boston, MA 02108',
        hashPasswordSHA1('fortune123'),
        'user',
      ]
    );
    demoUserId = res.lastID;
  }

  // 3. Seed products (idempotent by slug)
  for (const p of seedProducts) {
    const existing = await get('SELECT id FROM products WHERE slug = ?', [p.slug]);
    if (!existing) {
      await run(
        `INSERT INTO products (
          slug, name, category, collection, gem_type, zodiac_signs, price, compare_price,
          stock, sku, image, gallery_json, badge, rating, review_count, short_desc, full_desc,
          traditional_significance, benefits_json, origin, properties_json, recommended_usage,
          seo_title, seo_description, seo_keywords, featured, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          p.slug,
          p.name,
          p.category,
          p.collection,
          p.gem_type,
          p.zodiac_signs,
          p.price,
          p.compare_price,
          p.stock,
          p.sku,
          p.image,
          JSON.stringify(p.gallery || [p.image]),
          p.badge || '',
          p.rating || 4.9,
          p.review_count || 0,
          p.short_desc,
          p.full_desc,
          p.traditional_significance,
          JSON.stringify(p.benefits || []),
          p.origin,
          JSON.stringify(p.properties || {}),
          p.recommended_usage,
          p.seo_title || `${p.name} | Fortune Gems (FL)`,
          p.seo_description || p.short_desc,
          p.seo_keywords || `${p.gem_type}, ${p.category}, fortune gems, lucky jewelry`,
          p.featured ? 1 : 0,
          1,
        ]
      );
    }
  }

  // 4. Seed blogs (idempotent by slug)
  for (const b of seedBlogs) {
    const existing = await get('SELECT id FROM blogs WHERE slug = ?', [b.slug]);
    if (!existing) {
      await run(
        `INSERT INTO blogs (
          slug, title, excerpt, content_html, cover_image, author, category,
          tags_json, meta_title, meta_description, meta_keywords, faq_json, read_time, published, published_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          b.slug,
          b.title,
          b.excerpt,
          b.content_html,
          b.cover_image,
          b.author,
          b.category,
          JSON.stringify(b.tags || []),
          b.meta_title,
          b.meta_description,
          b.meta_keywords,
          JSON.stringify(b.faq || []),
          b.read_time,
          1,
          b.published_at,
        ]
      );
    }
  }

  // 5. Seed customer reviews (only if table is empty)
  const revCount = await get('SELECT COUNT(*) AS count FROM reviews');
  if (!revCount || revCount.count === 0) {
    for (const r of seedReviews) {
      const prod = await get('SELECT id FROM products WHERE slug = ?', [r.product_slug]);
      if (prod) {
        await run(
          `INSERT INTO reviews (product_id, author_name, author_location, rating, title, comment, verified)
           VALUES (?, ?, ?, ?, ?, ?, 1)`,
          [prod.id, r.author_name, r.author_location, r.rating, r.title, r.comment]
        );
      }
    }
  }

  // 6. Recalculate ratings and review counts accurately
  const prodRows = await all('SELECT id FROM products');
  for (const p of prodRows) {
    const stat = await get(
      'SELECT COUNT(*) AS cnt, COALESCE(AVG(rating), 4.9) AS avgRating FROM reviews WHERE product_id = ?',
      [p.id]
    );
    if (stat && stat.cnt > 0) {
      await run('UPDATE products SET rating = ?, review_count = ? WHERE id = ?', [
        Math.round(stat.avgRating * 10) / 10,
        stat.cnt,
        p.id,
      ]);
    }
  }

  // 7. Seed two sample orders if orders table is empty
  const ordCount = await get('SELECT COUNT(*) AS count FROM orders');
  if (!ordCount || ordCount.count === 0) {
    const sample1 = await get('SELECT id, name, image, price FROM products WHERE slug = ?', [
      'celestial-akoya-pearl-locket',
    ]);
    const sample2 = await get('SELECT id, name, image, price FROM products WHERE slug = ?', [
      'imperial-emerald-prosperity-ring',
    ]);
    if (sample1 && sample2) {
      const order1 = await run(
        `INSERT INTO orders (
          order_number, user_id, customer_name, customer_email, customer_contact,
          shipping_address, payment_method, subtotal, shipping_fee, discount, total, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          'FL-2026-1001',
          demoUserId,
          'Elara Vance',
          'elara.vance@example.com',
          '+1-212-555-0148',
          '42 Moonstone Crescent, Suite 8B, Boston, MA 02108',
          'Card (Demo)',
          sample1.price,
          0,
          0,
          sample1.price,
          'Delivered',
        ]
      );
      await run(
        `INSERT INTO order_items (order_id, product_id, product_name, product_image, unit_price, quantity, variant, line_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          order1.lastID,
          sample1.id,
          sample1.name,
          sample1.image,
          sample1.price,
          1,
          '18" Gold Chain',
          sample1.price,
        ]
      );

      const order2 = await run(
        `INSERT INTO orders (
          order_number, user_id, customer_name, customer_email, customer_contact,
          shipping_address, payment_method, subtotal, shipping_fee, discount, total, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          'FL-2026-1002',
          null,
          'Julian Mercer',
          'julian.mercer@example.com',
          '+44-20-7946-0912',
          '18 Sovereign Square, Mayfair, London W1K 2DB',
          'UPI / Bank Transfer',
          sample2.price,
          0,
          0,
          sample2.price,
          'Blessed & Packed',
        ]
      );
      await run(
        `INSERT INTO order_items (order_id, product_id, product_name, product_image, unit_price, quantity, variant, line_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          order2.lastID,
          sample2.id,
          sample2.name,
          sample2.image,
          sample2.price,
          1,
          'US Size 8',
          sample2.price,
        ]
      );
    }
  }
}

async function initDb() {
  db = await openDatabase();
  await createSchema();
  await seedDatabase();
  return db;
}

module.exports = {
  initDb,
  run,
  get,
  all,
  dbPath,
};
