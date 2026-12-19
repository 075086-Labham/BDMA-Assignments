// Shared validation suite. Usage: runChecks(suffix) where suffix is '_raw' or ''.
function runChecks(sfx) {
  const d = db.getSiblingDB('retail_a1');
  const O = d['orders'+sfx], C = d['customers'+sfx], P = d['products'+sfx], S = d['stores'+sfx];
  const res = {};
  res.row_counts = { stores: S.countDocuments(), customers: C.countDocuments(), products: P.countDocuments(), orders: O.countDocuments() };
  // --- Uniqueness
  const dupOrders = O.aggregate([{$group:{_id:'$order_id',n:{$sum:1}}},{$match:{n:{$gt:1}}}]).toArray();
  res.duplicate_order_ids = dupOrders.length;
  res.surplus_duplicate_order_rows = dupOrders.reduce((a,x)=>a+x.n-1,0);
  const dupCust = C.aggregate([{$group:{_id:{name:'$name',city:'$city',joined:'$joined'},n:{$sum:1}}},{$match:{n:{$gt:1}}}]).toArray();
  res.duplicate_customers_by_name_city_joined = dupCust.length;
  res.duplicate_customer_ids = C.aggregate([{$group:{_id:'$customer_id',n:{$sum:1}}},{$match:{n:{$gt:1}}}]).toArray().length;
  // --- Missing
  res.missing = {
    customers_email: C.countDocuments({$or:[{email:null},{email:{$exists:false}}]}),
    customers_loyalty_tier: C.countDocuments({loyalty_tier:{$exists:false}}),
    orders_payment_method: O.countDocuments({$or:[{payment_method:null},{payment_method:{$exists:false}}]})
  };
  // --- Types
  res.type_issues = {
    order_total_not_numeric: O.countDocuments({order_total:{$not:{$type:'number'}}}),
    line_qty_not_numeric: O.countDocuments({lines:{$elemMatch:{qty:{$not:{$type:'number'}}}}})
  };
  // --- Category variants
  const allowedCat = ['Grocery','Electronics','Clothing','Home','Beauty','Toys'];
  res.product_category_not_in_allowed_list = P.countDocuments({category:{$nin:allowedCat}});
  res.distinct_product_categories = P.distinct('category').length;
  res.payment_not_in_allowed_list = O.countDocuments({payment_method:{$nin:['Card','UPI','Cash','Wallet','Unknown']}}) - res.missing.orders_payment_method*(sfx===''?0:1);
  res.status_not_in_allowed_list = O.countDocuments({status:{$nin:['Delivered','Cancelled','Returned']}});
  // --- Ranges
  res.invalid_ranges = {
    line_qty_le_0: O.countDocuments({lines:{$elemMatch:{qty:{$lte:0}}}}),
    product_unit_price_le_0: P.countDocuments({unit_price:{$lte:0}})
  };
  // --- Dates
  if (sfx === '_raw') {
    res.dates = {
      order_date_wrong_format: O.countDocuments({order_date:{$type:'string',$not:/^\d{4}-\d{2}-\d{2}$/}}),
      order_date_after_today_2026_12_18: O.countDocuments({order_date:{$regex:/^\d{4}/, $gt:'2026-12-18'}}),
      customer_joined_in_future: C.countDocuments({joined:{$gt:'2026-12-18'}})
    };
  } else {
    res.dates = {
      order_date_not_a_date_type: O.countDocuments({order_date:{$not:{$type:'date'}}}),
      order_date_after_today_2026_12_18: O.countDocuments({order_date:{$gt:ISODate('2026-12-18')}}),
      customer_joined_in_future: C.countDocuments({joined:{$gt:ISODate('2026-12-18')}})
    };
  }
  // --- Referential integrity
  const cids = new Set(C.distinct('customer_id')), sids = new Set(S.distinct('store_id')), pids = new Set(P.distinct('product_id'));
  let oc=0, os=0, op=0, mis=0;
  O.find().forEach(o => {
    if (!cids.has(o.customer_id)) oc++;
    if (!sids.has(o.store_id)) os++;
    if (o.lines.some(l => !pids.has(l.product_id))) op++;
    const tot = o.lines.reduce((a,l)=>a+Number(l.qty)*Number(l.unit_price),0);
    if (Math.abs(tot - Number(o.order_total)) > 0.01) mis++;
  });
  res.broken_references = { orders_with_unknown_customer: oc, orders_with_unknown_store: os, orders_with_unknown_product: op };
  res.orders_total_not_equal_sum_of_lines = mis;
  return res;
}
