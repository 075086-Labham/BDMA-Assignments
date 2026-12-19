// Run: mongosh --quiet airbnb_a2 --file 04_validate_clean.js   (repeat of the checks after cleaning)
const d = db.getSiblingDB('airbnb_a2'); const L = d.listings; const n = f => L.countDocuments(f);
printjson({
  rows: n({}), distinct_ids: L.distinct('_id').length,
  types_ok: { availability_not_int: n({availability_365:{$not:{$type:'int'}}}), min_nights_not_int: n({'booking.minimum_nights':{$not:{$type:'int'}}}), reviews_count_not_int: n({'reviews.count':{$not:{$type:'int'}}}),
              last_review_neither_date_nor_null: n({'reviews.last_review':{$not:{$type:['date','null']}}}), verified_not_bool: n({'host.identity_verified':{$not:{$type:'bool'}}}) },
  placeholders_remaining: { zero_reviews_with_last_review: n({'reviews.count':0,'reviews.last_review':{$ne:null}}), zero_reviews_with_rating: n({'reviews.count':0,'reviews.rating':{$ne:null}}), reviews_with_rating_missing: n({'reviews.count':{$gt:0},'reviews.rating':null}) },
  still_invalid_but_flagged: { availability_out_of_range: n({$or:[{availability_365:{$lt:0}},{availability_365:{$gt:365}}]}), flagged: n({qc_flags:'availability_out_of_range'}),
                               min_nights_le_0: n({'booking.minimum_nights':{$lte:0}}), flagged_min_nights: n({qc_flags:'minimum_nights_invalid'}) },
  referential: { listings_whose_neighbourhood_missing_in_neighbourhoods: L.aggregate([{$lookup:{from:'neighbourhoods',localField:'location.neighbourhood',foreignField:'neighbourhood',as:'x'}},{$match:{x:{$size:0}}},{$count:'k'}]).toArray()[0]?.k ?? 0,
                 borough_mismatch_vs_neighbourhoods: L.aggregate([{$lookup:{from:'neighbourhoods',localField:'location.neighbourhood',foreignField:'neighbourhood',as:'x'}},{$unwind:'$x'},{$match:{$expr:{$ne:['$x.neighbourhood_group','$location.neighbourhood_group']}}},{$count:'k'}]).toArray()[0]?.k ?? 0 },
  sum_of_neighbourhood_listings_equals_rows: d.neighbourhoods.aggregate([{$group:{_id:null,t:{$sum:'$listings'}}}]).next().t
});
