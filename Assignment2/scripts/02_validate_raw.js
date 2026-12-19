// Run: mongosh --quiet airbnb_a2 --file 02_validate_raw.js
const R = db.getSiblingDB('airbnb_a2').listings_raw;
const n = f => R.countDocuments(f);
const out = {};
out.source_scope = { rows: n({}), distinct_listing_ids: R.distinct('id').length, date_range_last_review: R.aggregate([{$group:{_id:null,min:{$min:'$last_review'},max:{$max:'$last_review'}}},{$project:{_id:0}}]).next() };
out.uniqueness = {
  duplicate_listing_ids: R.aggregate([{$group:{_id:'$id',c:{$sum:1}}},{$match:{c:{$gt:1}}},{$count:'k'}]).toArray()[0]?.k ?? 0,
  duplicate_rows_on_host_name_coords: R.aggregate([{$group:{_id:{h:'$host_id',n:'$name',la:'$lat',lo:'$long'},c:{$sum:1}}},{$match:{c:{$gt:1}}},{$count:'k'}]).toArray()[0]?.k ?? 0
};
const fields = ['id','name','host_id','host_identity_verified','host_name','neighbourhood_group','neighbourhood','lat','long','instant_bookable','cancellation_policy','room_type','construction_year','price','service_fee','minimum_nights','number_of_reviews','last_review','reviews_per_month','review_rate_number','calculated_host_listings_count','availability_365','house_rules'];
out.missing_or_null_per_field = Object.fromEntries(fields.map(f => [f, n({$or:[{[f]:null},{[f]:{$exists:false}},{[f]:''}]})]));
out.type_check = { non_numeric_in_numeric_fields: fields.filter(f=>['price','service_fee','minimum_nights','availability_365','number_of_reviews','review_rate_number'].includes(f)).map(f=>[f,n({[f]:{$not:{$type:'number'}}})]),
                   last_review_not_yyyy_mm_dd: n({last_review:{$not:/^\d{4}-\d{2}-\d{2}$/}}),
                   instant_bookable_not_boolean: n({instant_bookable:{$not:{$type:'bool'}}}) };
out.category_values = { neighbourhood_group: R.distinct('neighbourhood_group'), room_type: R.distinct('room_type'), cancellation_policy: R.distinct('cancellation_policy'), host_identity_verified: R.distinct('host_identity_verified'), distinct_neighbourhoods: R.distinct('neighbourhood').length,
  neighbourhoods_with_leading_trailing_space_or_case_dupes: (()=>{const v=R.distinct('neighbourhood'); const m={}; v.forEach(x=>{const k=x.trim().toLowerCase(); m[k]=(m[k]||0)+1}); return Object.values(m).filter(c=>c>1).length;})(),
  neighbourhoods_in_more_than_one_group: R.aggregate([{$group:{_id:'$neighbourhood',g:{$addToSet:'$neighbourhood_group'}}},{$match:{'g.1':{$exists:true}}},{$count:'k'}]).toArray()[0]?.k ?? 0 };
const meanPrice = R.aggregate([{$group:{_id:null,m:{$avg:'$price'}}}]).next().m;
out.validity = {
  price_le_0: n({price:{$lte:0}}), service_fee_lt_0: n({service_fee:{$lt:0}}),
  availability_365_lt_0: n({availability_365:{$lt:0}}), availability_365_gt_365: n({availability_365:{$gt:365}}),
  minimum_nights_le_0: n({minimum_nights:{$lte:0}}), minimum_nights_gt_365: n({minimum_nights:{$gt:365}}),
  rating_outside_1_to_5: n({$or:[{review_rate_number:{$lt:1}},{review_rate_number:{$gt:5}}]}),
  negative_review_counts: n({$or:[{number_of_reviews:{$lt:0}},{reviews_per_month:{$lt:0}}]}),
  construction_year_outside_1800_2022: n({$or:[{construction_year:{$lt:1800}},{construction_year:{$gt:2022}}]}),
  coordinates_outside_nyc_bbox: n({$or:[{lat:{$lt:40.4}},{lat:{$gt:41}},{long:{$lt:-74.3}},{long:{$gt:-73.6}}]}),
  host_listings_count_lt_1: n({calculated_host_listings_count:{$lt:1}})
};
out.plausibility = {
  reviews_per_month_gt_30: n({reviews_per_month:{$gt:30}}),
  service_fee_to_price_ratio_outside_15_25pct: n({$expr:{$or:[{$lt:[{$divide:['$service_fee','$price']},0.15]},{$gt:[{$divide:['$service_fee','$price']},0.25]}]}}),
  price_equals_dataset_mean_imputation_value: n({$expr:{$lt:[{$abs:{$subtract:['$price',meanPrice]}},1e-6]}}),
  mean_price_used: meanPrice,
  zero_reviews_but_has_last_review_date: n({number_of_reviews:0,last_review:{$ne:null}}),
  zero_reviews_distinct_last_review_values: R.distinct('last_review',{number_of_reviews:0}),
  zero_reviews_distinct_reviews_per_month_values: R.distinct('reviews_per_month',{number_of_reviews:0}),
  zero_reviews_but_has_rating: n({number_of_reviews:0,review_rate_number:{$gte:1}}),
  availability_exactly_0: n({availability_365:0})
};
out.host_consistency_info = { listings_in_sample_whose_host_id_appears_once: R.aggregate([{$group:{_id:'$host_id',c:{$sum:1}}},{$match:{c:1}},{$count:'k'}]).next().k,
  distinct_host_ids: R.distinct('host_id').length };
printjson(out);
