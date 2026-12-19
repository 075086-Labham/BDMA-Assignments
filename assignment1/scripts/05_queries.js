// Run: mongosh --quiet --file 05_queries.js
const d = db.getSiblingDB('retail_a1');
const h = t => print('\n===== ' + t + ' =====');

h('Q1 FILTER: delivered UPI orders at store S03 in 2024 (count)');
print(d.orders.countDocuments({status:'Delivered', payment_method:'UPI', store_id:'S03', order_date:{$gte:ISODate('2024-01-01'), $lt:ISODate('2025-01-01')}}));

h('Q2 FILTER + PROJECTION + SORT + LIMIT: 5 most valuable Delivered orders');
printjson(d.orders.find({status:'Delivered'}, {_id:0, order_id:1, customer_id:1, order_total:1, order_date:1}).sort({order_total:-1}).limit(5).toArray());

h('Q3 COUNT per status');
printjson(d.orders.aggregate([{$group:{_id:'$status', orders:{$sum:1}}},{$sort:{orders:-1}}]).toArray());

h('Q4 COMPARISON + ARRAY query: Electronics products priced above 30000 (sorted, projected)');
printjson(d.products.find({category:'Electronics', unit_price:{$gt:30000}}, {_id:0, product_id:1, name:1, unit_price:1}).sort({unit_price:-1}).toArray());

h('Q5 EMBEDDED ARRAY: orders containing a line with qty >= 4 (count) and one sample');
print(d.orders.countDocuments({lines:{$elemMatch:{qty:{$gte:4}}}}));
printjson(d.orders.findOne({lines:{$elemMatch:{qty:{$gte:4}}}}, {_id:0, order_id:1, lines:1}));

h('Q6 REFERENCE ($lookup orders -> customers): top 5 customers by Delivered revenue');
printjson(d.orders.aggregate([
  {$match:{status:'Delivered'}},
  {$group:{_id:'$customer_id', orders:{$sum:1}, revenue:{$sum:'$order_total'}}},
  {$sort:{revenue:-1}}, {$limit:5},
  {$lookup:{from:'customers', localField:'_id', foreignField:'customer_id', as:'c'}},
  {$unwind:'$c'},
  {$project:{_id:0, customer_id:'$_id', name:'$c.name', city:'$c.city', tier:'$c.loyalty_tier', orders:1, revenue:{$round:['$revenue',2]}}}
]).toArray());

h('Q7 EMBEDDED + REFERENCE ($unwind lines, $lookup products): revenue by product category (Delivered)');
printjson(d.orders.aggregate([
  {$match:{status:'Delivered'}}, {$unwind:'$lines'},
  {$lookup:{from:'products', localField:'lines.product_id', foreignField:'product_id', as:'p'}}, {$unwind:'$p'},
  {$group:{_id:'$p.category', units:{$sum:'$lines.qty'}, revenue:{$sum:'$lines.line_total'}}},
  {$sort:{revenue:-1}}, {$project:{_id:0, category:'$_id', units:1, revenue:{$round:['$revenue',2]}}}
]).toArray());

h('Q8 REFERENCE ($lookup orders -> stores): orders and revenue by region');
printjson(d.orders.aggregate([
  {$match:{status:'Delivered'}},
  {$lookup:{from:'stores', localField:'store_id', foreignField:'store_id', as:'s'}}, {$unwind:'$s'},
  {$group:{_id:'$s.region', orders:{$sum:1}, revenue:{$sum:'$order_total'}}},
  {$sort:{revenue:-1}}, {$project:{_id:0, region:'$_id', orders:1, revenue:{$round:['$revenue',2]}}}
]).toArray());

h('Q9 Monthly Delivered revenue, 2024 (date operators)');
printjson(d.orders.aggregate([
  {$match:{status:'Delivered', order_date:{$gte:ISODate('2024-01-01'), $lt:ISODate('2025-01-01')}}},
  {$group:{_id:{$month:'$order_date'}, orders:{$sum:1}, revenue:{$sum:'$order_total'}}},
  {$sort:{_id:1}}, {$project:{_id:0, month:'$_id', orders:1, revenue:{$round:['$revenue',2]}}}
]).toArray());

h('Q10 Customers with NO orders (anti-join with $lookup)');
print('customers without any order: ' + d.customers.aggregate([
  {$lookup:{from:'orders', localField:'customer_id', foreignField:'customer_id', as:'o'}},
  {$match:{o:{$size:0}}}
]).toArray().length + '  (of ' + d.customers.countDocuments() + ' customers)');

h('Q11 Quarantined orders by reason (audit of what cleaning set aside)');
printjson(d.orders_quarantine.aggregate([{$unwind:'$quarantine_reasons'},{$group:{_id:'$quarantine_reasons',n:{$sum:1}}},{$sort:{n:-1}}]).toArray());

h('Q12 Validator test: inserting an invalid order must be rejected');
try { d.orders.insertOne({order_id:'TEST', customer_id:'C0001', store_id:'S01', order_date:new Date(), status:'Pending', lines:[{product_id:'P001',qty:1,unit_price:10}], order_total:10}); print('UNEXPECTED: accepted'); }
catch(e) { print('Rejected as expected: code ' + e.code + ' - ' + e.message); }
