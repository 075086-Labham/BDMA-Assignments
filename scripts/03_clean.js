// Run: mongosh --quiet airbnb_a2 --file 03_clean.js
// Builds the structured, typed, flagged `listings` collection from `listings_raw` with ONE aggregation pipeline ($out).
// Nothing is deleted: suspect records are FLAGGED in qc_flags, so analyses can exclude them explicitly and reconcile counts.
const d = db.getSiblingDB('airbnb_a2'); const R = d.listings_raw;
const meanPrice = R.aggregate([{$group:{_id:null,m:{$avg:'$price'}}}]).next().m;
const flag = (cond, name) => ({$cond:[cond, [name], []]});
R.aggregate([
 {$project:{
  _id:'$id', listing_id:'$id', name:1, room_type:1,
  construction_year:{$toInt:'$construction_year'}, house_rules:1,
  host:{host_id:'$host_id', name:'$host_name', identity_verified:{$eq:['$host_identity_verified','verified']}, listings_count:{$toInt:'$calculated_host_listings_count'}},
  location:{neighbourhood_group:'$neighbourhood_group', neighbourhood:'$neighbourhood', geo:{type:{$literal:'Point'}, coordinates:['$long','$lat']}},
  booking:{instant_bookable:'$instant_bookable', cancellation_policy:'$cancellation_policy', minimum_nights:{$toInt:'$minimum_nights'}},
  pricing:{price:'$price', service_fee:'$service_fee'},
  reviews:{
    count:{$toInt:'$number_of_reviews'},
    last_review:{$cond:[{$eq:['$number_of_reviews',0]}, null, {$dateFromString:{dateString:'$last_review', format:'%Y-%m-%d'}}]},
    per_month:{$cond:[{$eq:['$number_of_reviews',0]}, null, '$reviews_per_month']},
    rating:{$cond:[{$eq:['$number_of_reviews',0]}, null, {$toInt:'$review_rate_number'}]}},
  availability_365:{$toInt:'$availability_365'},
  qc_flags:{$concatArrays:[
    flag({$or:[{$lt:['$availability_365',0]},{$gt:['$availability_365',365]}]}, 'availability_out_of_range'),
    flag({$lte:['$minimum_nights',0]}, 'minimum_nights_invalid'),
    flag({$lt:[{$abs:{$subtract:['$price',meanPrice]}},1e-6]}, 'price_imputed_mean'),
    flag({$eq:['$number_of_reviews',0]}, 'no_reviews_placeholders_nulled'),
    flag({$gt:['$reviews_per_month',30]}, 'reviews_per_month_outlier_retained'),
    flag({$or:[{$lt:[{$divide:['$service_fee','$price']},0.15]},{$gt:[{$divide:['$service_fee','$price']},0.25]}]}, 'service_fee_ratio_odd_retained')
  ]}
 }},
 {$out:'listings'}
]);
d.listings.createIndex({'location.neighbourhood_group':1,room_type:1});
d.listings.createIndex({'location.neighbourhood':1});
d.listings.createIndex({'location.geo':'2dsphere'});
d.listings.createIndex({qc_flags:1});

// reference collection: neighbourhood -> borough (validates the hierarchy; used for $lookup)
d.listings.aggregate([{$group:{_id:'$location.neighbourhood', neighbourhood_group:{$first:'$location.neighbourhood_group'}, listings:{$sum:1}}},
  {$project:{_id:0, neighbourhood:'$_id', neighbourhood_group:1, listings:1}}, {$out:'neighbourhoods'}]);
d.neighbourhoods.createIndex({neighbourhood:1},{unique:true});

const flagCounts = d.listings.aggregate([{$unwind:'$qc_flags'},{$group:{_id:'$qc_flags',n:{$sum:1}}},{$sort:{n:-1}}]).toArray();
printjson({ raw_rows:R.countDocuments(), cleaned_rows:d.listings.countDocuments(), rows_removed:R.countDocuments()-d.listings.countDocuments(),
  neighbourhoods:d.neighbourhoods.countDocuments(), listings_with_no_flags:d.listings.countDocuments({qc_flags:{$size:0}}), flag_counts:flagCounts });
