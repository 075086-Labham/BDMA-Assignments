// Run: mongosh --quiet --file 03_clean.js
// Builds cleaned collections from *_raw, quarantines unfixable orders, logs every action with counts.
const d = db.getSiblingDB('retail_a1');
const log = {};
const bump = (k, n=1) => log[k] = (log[k]||0) + n;
const TODAY = new Date('2026-12-18');

// ---------- STORES (no issues expected) ----------
d.stores.drop();
d.stores.insertMany(d.stores_raw.find({}, {_id:0}).toArray());

// ---------- PRODUCTS ----------
const catMap = {electronics:'Electronics',electronic:'Electronics',grocery:'Grocery',groceries:'Grocery',clothing:'Clothing',clothes:'Clothing',home:'Home',beauty:'Beauty',toys:'Toys'};
d.products.drop();
const prods = d.products_raw.find({}, {_id:0}).toArray().map(p => {
  const c = catMap[p.category.trim().toLowerCase()];
  if (c !== p.category) bump('products.category_normalised');
  p.category = c;
  if (p.unit_price <= 0) { p.unit_price = Math.abs(p.unit_price); bump('products.negative_price_made_positive'); }
  return p;
});
d.products.insertMany(prods);

// ---------- CUSTOMERS ----------
d.customers.drop();
const seen = new Set(); const custClean = [];
d.customers_raw.find({}, {_id:0}).sort({customer_id:1}).forEach(c => {
  const key = [c.name, c.city, c.joined].join('|');
  if (seen.has(key)) { bump('customers.duplicate_removed'); return; }   // keep earliest customer_id
  seen.add(key);
  if (!c.loyalty_tier) { c.loyalty_tier = 'Unassigned'; bump('customers.loyalty_tier_missing_set_Unassigned'); }
  if (c.email === null) bump('customers.email_missing_retained_as_null');
  if (c.joined > '2026-12-18') { c.joined = null; bump('customers.future_joined_set_null'); } else c.joined = new Date(c.joined);
  custClean.push(c);
});
d.customers.insertMany(custClean);

// ---------- ORDERS ----------
d.orders.drop(); d.orders_quarantine.drop();
const cids = new Set(custClean.map(c=>c.customer_id)), sids = new Set(d.stores.distinct('store_id')), pids = new Set(prods.map(p=>p.product_id));
const payMap = {card:'Card',upi:'UPI',cash:'Cash',wallet:'Wallet'};
const statMap = {delivered:'Delivered',cancelled:'Cancelled',canceled:'Cancelled',returned:'Returned'};
const seenO = new Set(), good = [], bad = [];
d.orders_raw.find({}, {_id:0}).forEach(o => {
  if (seenO.has(o.order_id)) { bump('orders.exact_duplicate_removed'); return; }
  seenO.add(o.order_id);
  // normalise
  if (o.payment_method === null) { o.payment_method = 'Unknown'; bump('orders.payment_missing_set_Unknown'); }
  else { const p = payMap[o.payment_method.trim().toLowerCase()]; if (p !== o.payment_method) bump('orders.payment_normalised'); o.payment_method = p; }
  const s = statMap[o.status.trim().toLowerCase()]; if (s !== o.status) bump('orders.status_normalised'); o.status = s;
  if (typeof o.order_total === 'string') { o.order_total = parseFloat(o.order_total); bump('orders.order_total_cast_to_number'); }
  o.lines.forEach(l => { if (typeof l.qty === 'string') { l.qty = parseInt(l.qty); bump('orders.line_qty_cast_to_int'); } });
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(o.order_date)) { const [dd,mm,yy] = o.order_date.split('/'); o.order_date = `${yy}-${mm}-${dd}`; bump('orders.date_reformatted_dd/mm/yyyy'); }
  o.order_date = new Date(o.order_date);
  // quarantine rules (cannot be repaired without guessing)
  const reasons = [];
  if (o.order_date > TODAY) reasons.push('future_order_date');
  if (!cids.has(o.customer_id)) reasons.push('unknown_customer');
  if (!sids.has(o.store_id)) reasons.push('unknown_store');
  if (o.lines.some(l => !pids.has(l.product_id))) reasons.push('unknown_product');
  if (o.lines.some(l => l.qty <= 0)) reasons.push('non_positive_qty');
  if (reasons.length) { o.quarantine_reasons = reasons; bad.push(o); reasons.forEach(r => bump('orders.quarantined_reason.' + r)); return; }
  // repair: total = sum of lines (lines are the source of truth)
  const tot = Math.round(o.lines.reduce((a,l)=>a+l.qty*l.unit_price,0)*100)/100;
  if (Math.abs(tot - o.order_total) > 0.01) { o.order_total = tot; bump('orders.total_recomputed_from_lines'); }
  o.lines.forEach(l => l.line_total = Math.round(l.qty*l.unit_price*100)/100);
  good.push(o);
});
d.orders.insertMany(good);
if (bad.length) d.orders_quarantine.insertMany(bad);
bump('orders.quarantined_total', bad.length);
log.final_counts = { stores: d.stores.countDocuments(), customers: d.customers.countDocuments(), products: d.products.countDocuments(), orders: d.orders.countDocuments(), orders_quarantine: d.orders_quarantine.countDocuments() };
printjson(log);

// ---------- Indexes & schema validation on the cleaned model ----------
d.orders.createIndex({order_id:1},{unique:true}); d.customers.createIndex({customer_id:1},{unique:true});
d.products.createIndex({product_id:1},{unique:true}); d.stores.createIndex({store_id:1},{unique:true});
d.orders.createIndex({customer_id:1}); d.orders.createIndex({order_date:1});
d.runCommand({collMod:'orders', validator:{$jsonSchema:{bsonType:'object', required:['order_id','customer_id','store_id','order_date','status','lines','order_total'],
  properties:{status:{enum:['Delivered','Cancelled','Returned']}, payment_method:{enum:['Card','UPI','Cash','Wallet','Unknown']},
  order_date:{bsonType:'date'}, order_total:{bsonType:['double','int']}, lines:{bsonType:'array',minItems:1,items:{bsonType:'object',required:['product_id','qty','unit_price'],properties:{qty:{bsonType:['int','long','double'],minimum:1}}}}}}}, validationLevel:'strict'});
print('Indexes + $jsonSchema validator applied to orders');
