// PROBLEM 1 - Where should a new host list? Run: mongosh --quiet airbnb_a2 --file 05_problem1.js   (needs MongoDB 7.0+ for $median)
// Metric (per listing): est_booked_nights = 365 - availability_365 ;  revenue_proxy = price * est_booked_nights
// Population: listings with valid availability (0..365) and a non-imputed price.
const L = db.getSiblingDB('airbnb_a2').listings;
const h = t => print('\n===== ' + t + ' =====');
const POP = {qc_flags:{$nin:['availability_out_of_range','price_imputed_mean']}};
const ADD = {$addFields:{booked:{$subtract:[365,'$availability_365']}, rev:{$multiply:['$pricing.price',{$subtract:[365,'$availability_365']}]}}};

h('P1-Q1 Population definition: counts at each filter step');
printjson({ all: L.countDocuments(), valid_availability: L.countDocuments({qc_flags:{$ne:'availability_out_of_range'}}), valid_availability_and_real_price: L.countDocuments(POP) });

h('P1-Q2 Borough x room type: n, median/mean booked nights, median price, median revenue proxy (n >= 100)');
printjson(L.aggregate([
  {$match:POP}, ADD,
  {$group:{_id:{borough:'$location.neighbourhood_group', room:'$room_type'}, listings:{$sum:1}, mean_booked_nights:{$avg:'$booked'},
           median_price:{$median:{input:'$pricing.price',method:'approximate'}}, median_revenue_proxy:{$median:{input:'$rev',method:'approximate'}}, mean_revenue_proxy:{$avg:'$rev'}}},
  {$match:{listings:{$gte:100}}},
  {$sort:{median_revenue_proxy:-1}},
  {$project:{_id:0, borough:'$_id.borough', room_type:'$_id.room', listings:1, mean_booked_nights:{$round:['$mean_booked_nights',1]}, median_price:{$round:['$median_price',0]}, median_revenue_proxy:{$round:['$median_revenue_proxy',0]}, mean_revenue_proxy:{$round:['$mean_revenue_proxy',0]}}}
]).toArray());

h('P1-Q3 Top 10 neighbourhoods for Entire home/apt by median revenue proxy (n >= 100)');
printjson(L.aggregate([
  {$match:{...POP, room_type:'Entire home/apt'}}, ADD,
  {$group:{_id:{n:'$location.neighbourhood', b:'$location.neighbourhood_group'}, listings:{$sum:1}, median_revenue_proxy:{$median:{input:'$rev',method:'approximate'}}, mean_booked_nights:{$avg:'$booked'}, median_price:{$median:{input:'$pricing.price',method:'approximate'}}}},
  {$match:{listings:{$gte:100}}}, {$sort:{median_revenue_proxy:-1}}, {$limit:10},
  {$project:{_id:0, neighbourhood:'$_id.n', borough:'$_id.b', listings:1, median_price:{$round:['$median_price',0]}, mean_booked_nights:{$round:['$mean_booked_nights',1]}, median_revenue_proxy:{$round:['$median_revenue_proxy',0]}}}
]).toArray());

h('P1-Q4 Sensitivity: same table but EXCLUDING availability_365 = 0 (calendar may be blocked, not booked)');
printjson(L.aggregate([
  {$match:{...POP, availability_365:{$gt:0}}}, ADD,
  {$group:{_id:{borough:'$location.neighbourhood_group', room:'$room_type'}, listings:{$sum:1}, median_revenue_proxy:{$median:{input:'$rev',method:'approximate'}}}},
  {$match:{listings:{$gte:100}}}, {$sort:{median_revenue_proxy:-1}}, {$limit:6},
  {$project:{_id:0, borough:'$_id.borough', room_type:'$_id.room', listings:1, median_revenue_proxy:{$round:['$median_revenue_proxy',0]}}}
]).toArray());

h('P1-Q5 Spread check: is the borough ranking driven by price or by booked nights? (Entire home/apt)');
printjson(L.aggregate([
  {$match:{...POP, room_type:'Entire home/apt'}}, ADD,
  {$group:{_id:'$location.neighbourhood_group', listings:{$sum:1}, mean_price:{$avg:'$pricing.price'}, mean_booked_nights:{$avg:'$booked'}}},
  {$sort:{mean_booked_nights:-1}}, {$project:{_id:0, borough:'$_id', listings:1, mean_price:{$round:['$mean_price',0]}, mean_booked_nights:{$round:['$mean_booked_nights',1]}}}
]).toArray());
