# Assignment 2 — Two Business Problems, Analysed With MongoDB Queries (NYC Airbnb listings)

> **Author:** Labham Jain (lj) · **Database:** `airbnb_a2` · **Collections:** `listings_raw` → `listings` (+ `neighbourhoods`) · **Rows:** 69,305 listings
> Every output below was produced by running the scripts in `scripts/` against a real **MongoDB 7.0.50** server with **mongosh** (`$median` needs MongoDB ≥ 7.0). Renderings of all outputs and charts are in [`IMAGES.md`](IMAGES.md).

## Contents
1. [Dataset: source, scope and meaning](#1-dataset-source-scope-and-meaning)
2. [Document model and relationships](#2-document-model-and-relationships)
3. [Data dictionary](#3-data-dictionary)
4. [Quality checks, issues found and cleaning](#4-quality-checks-issues-found-and-cleaning)
5. [Problem 1 — where should a new host list?](#5-problem-1--where-should-a-new-host-list)
6. [Problem 2 — where is entire-home supply concentrated in multi-listing hosts?](#6-problem-2--commercial-concentration-of-entire-home-supply)
7. [Verification and reconciliation](#7-verification-and-reconciliation)
8. [Limitations](#8-limitations-across-both-problems)
9. [Reproduce / layout](#9-how-to-reproduce)

---

## 1. Dataset: source, scope and meaning

| Item | Detail |
|---|---|
| File | `data/airbnb_nyc_clean.csv` (23.7 MB, 69,305 rows × 23 columns) — the file provided for this assignment |
| What it is | Snapshot of short-term-rental **listings** in New York City (Airbnb-style): one row per listing |
| Record meaning | **One document = one listing** (with its host, location, price, booking rules and review summary) |
| Coverage | 5 boroughs, 239 neighbourhoods; `last_review` dates run **2012-07-11 → 2022-05-21**, so the snapshot was taken around mid-2022; `construction_year` 2003–2022 |
| Currency | Not stated in the file; **assumed USD** (price range 50–1,200) |
| **Source and licence** | ⚠️ **TO COMPLETE BEFORE SUBMISSION.** The file itself does not state where it came from. Its name and layout match public NYC Airbnb "open data" listing exports (e.g. Kaggle / Inside Airbnb-style datasets), but I could not verify the original publisher or licence. Write the exact download URL, publisher, date accessed and licence here: `____________________`. |

**Important honesty note about the data.** The file is labelled "clean", but §4 shows it still contains out-of-range values and *imputed placeholders* (see 4.2). Those are documented and handled explicitly rather than silently trusted.

## 2. Document model and relationships

One flat CSV was reshaped into **one document per listing** with embedded sub-documents, plus one small reference collection.

```mermaid
erDiagram
    NEIGHBOURHOODS ||--o{ LISTINGS : "location.neighbourhood (reference)"
    LISTINGS ||--|| HOST : "embedded host{}"
    LISTINGS ||--|| LOCATION : "embedded location{} incl. GeoJSON point"
    LISTINGS ||--|| BOOKING : "embedded booking{}"
    LISTINGS ||--|| PRICING : "embedded pricing{}"
    LISTINGS ||--|| REVIEWS : "embedded reviews{}"
```

| Data | Design | Why |
|---|---|---|
| host, location, booking, pricing, reviews | **Embedded** sub-documents (1 : 1 with the listing) | They describe only this listing and are always read together; no join cost; related fields grouped (e.g. `pricing.price`, `pricing.service_fee`). |
| host → listings | **Not split out** into a `hosts` collection | In this sample `host_id` is almost unique (69,304 distinct ids for 69,305 listings; 69,303 ids appear once), so a hosts collection would be ~1 : 1 and add joins for no benefit. The host's total listings are carried in `host.listings_count`. |
| neighbourhood → borough | **Referenced** collection `neighbourhoods` (239 docs) | A small lookup table that validates the hierarchy (each neighbourhood belongs to exactly one borough) and supports `$lookup`. |
| coordinates | GeoJSON `Point` `[long, lat]` with a `2dsphere` index | Enables geo queries. |
| quality flags | `qc_flags` array on every listing | Suspect records are **flagged, not deleted**, so analyses state their population explicitly and counts reconcile. |

Sample cleaned document (real output):

```text
{
  _id: 1001254,
  name: 'Clean & quiet apt home by the park',
  room_type: 'Private room',
  house_rules: "Clean up and treat the home the way you'd like your home to be treated.  No smoking.",
  listing_id: 1001254,
  construction_year: 2020,
  host: {
    host_id: Long('80014485718'),
    name: 'Madaline',
    identity_verified: false,
    listings_count: 6
  },
  location: {
    neighbourhood_group: 'Brooklyn',
    neighbourhood: 'Kensington',
    geo: {
      type: 'Point',
      coordinates: [
        -73.97237,
        40.64749
      ]
    }
  },
  booking: {
    instant_bookable: false,
    cancellation_policy: 'strict',
    minimum_nights: 10
  },
  pricing: {
    price: 966,
    service_fee: 193
  },
  reviews: {
    count: 9,
    last_review: ISODate('2021-10-19T00:00:00.000Z'),
    per_month: 0.21,
    rating: 4
  },
  availability_365: 286,
  qc_flags: []
}
```

## 3. Data dictionary

| Cleaned field | Source column | Type | Meaning / unit | Allowed values | Missing valid? |
|---|---|---|---|---|---|
| `_id`, `listing_id` | `id` | int | Listing identifier (PK) | unique | No |
| `name` | `name` | string | Listing title | free text | No |
| `room_type` | `room_type` | string | Type of rental | Entire home/apt, Private room, Shared room, Hotel room | No |
| `construction_year` | `construction_year` | int | Year building constructed | 1800–2022 (data: 2003–2022) | No |
| `house_rules` | `house_rules` | string | Host's rules text | free text | No |
| `host.host_id` | `host_id` | long | Host identifier | positive | No |
| `host.name` | `host_name` | string | Host first name | free text | No |
| `host.identity_verified` | `host_identity_verified` | bool | `verified` → true, `unconfirmed` → false | true/false | No |
| `host.listings_count` | `calculated_host_listings_count` | int | Number of listings the host has (platform-level) | ≥ 1 | No |
| `location.neighbourhood_group` | `neighbourhood_group` | string | Borough | Bronx, Brooklyn, Manhattan, Queens, Staten Island | No |
| `location.neighbourhood` | `neighbourhood` | string | Neighbourhood (belongs to one borough) | 239 values | No |
| `location.geo` | `long`, `lat` | GeoJSON Point | WGS-84 coordinates | inside NYC bounding box | No |
| `booking.instant_bookable` | `instant_bookable` | bool | Guests can book without host approval | true/false | No |
| `booking.cancellation_policy` | `cancellation_policy` | string | Cancellation rule | flexible, moderate, strict | No |
| `booking.minimum_nights` | `minimum_nights` | int | Minimum stay, nights | ≥ 1 (data max 13) | No — values ≤ 0 are flagged |
| `pricing.price` | `price` | double | Nightly price, **USD (assumed)** | > 0 (data 50–1,200) | No |
| `pricing.service_fee` | `service_fee` | double | Guest service fee, USD (≈ 20 % of price) | ≥ 0 | No |
| `reviews.count` | `number_of_reviews` | int | Total reviews | ≥ 0 | No |
| `reviews.last_review` | `last_review` | date \| null | Date of latest review | ≤ snapshot date | **Yes** — `null` when `reviews.count = 0` |
| `reviews.per_month` | `reviews_per_month` | double \| null | Average reviews per month | ≥ 0 | **Yes** — `null` when no reviews |
| `reviews.rating` | `review_rate_number` | int \| null | Guest rating 1–5 | 1–5 | **Yes** — `null` when no reviews |
| `availability_365` | `availability_365` | int | Days in the next 365 the listing is open for booking | 0–365 | No — values outside are flagged |
| `qc_flags` | (derived) | array of strings | Quality flags (see §4.3) | see §4.3 | Empty array = no flags |

## 4. Quality checks, issues found and cleaning

### 4.1 Checklist applied (`scripts/02_validate_raw.js`, run on `listings_raw`)

| Checklist item | Checks run | Result |
|---|---|---|
| Source & scope | row count, date range, record meaning | 69,305 rows; last_review 2012-07-11 → 2022-05-21 |
| Meaning & types | numeric/boolean/date type checks, date format regex | **0** type problems |
| Uniqueness | duplicate `id`; duplicates on host+name+coordinates | **0** duplicates |
| Missing values | null / absent / empty string in all 23 fields | **0** missing |
| Relationships | neighbourhood → borough is functional; later re-checked via `$lookup` | **0** neighbourhoods in >1 borough |
| Validity | price ≤ 0, availability range, min nights, rating range, year range, coordinates | **availability < 0: 370; availability > 365: 2,350; min nights ≤ 0: 10**; everything else 0 |
| Plausibility | outliers, fee/price ratio, zero-review consistency, constant placeholders | see 4.2 |
| Fitness for question | fields needed by P1/P2 present and valid | yes, after excluding flagged rows (see §5, §6) |

<details><summary>Full raw validation output (click to expand)</summary>

```text
{
  source_scope: {
    rows: 69305,
    distinct_listing_ids: 69305,
    date_range_last_review: {
      min: '2012-07-11',
      max: '2022-05-21'
    }
  },
  uniqueness: {
    duplicate_listing_ids: 0,
    duplicate_rows_on_host_name_coords: 0
  },
  missing_or_null_per_field: {
    id: 0,
    name: 0,
    host_id: 0,
    host_identity_verified: 0,
    host_name: 0,
    neighbourhood_group: 0,
    neighbourhood: 0,
    lat: 0,
    long: 0,
    instant_bookable: 0,
    cancellation_policy: 0,
    room_type: 0,
    construction_year: 0,
    price: 0,
    service_fee: 0,
    minimum_nights: 0,
    number_of_reviews: 0,
    last_review: 0,
    reviews_per_month: 0,
    review_rate_number: 0,
    calculated_host_listings_count: 0,
    availability_365: 0,
    house_rules: 0
  },
  type_check: {
    non_numeric_in_numeric_fields: [
      [
        'price',
        0
      ],
      [
        'service_fee',
        0
      ],
      [
        'minimum_nights',
        0
      ],
      [
        'number_of_reviews',
        0
      ],
      [
        'review_rate_number',
        0
      ],
      [
        'availability_365',
        0
      ]
    ],
    last_review_not_yyyy_mm_dd: 0,
    instant_bookable_not_boolean: 0
  },
  category_values: {
    neighbourhood_group: [
      'Bronx',
      'Brooklyn',
      'Manhattan',
      'Queens',
      'Staten Island'
    ],
    room_type: [
      'Entire home/apt',
      'Hotel room',
      'Private room',
      'Shared room'
    ],
    cancellation_policy: [
      'flexible',
      'moderate',
      'strict'
    ],
    host_identity_verified: [
      'unconfirmed',
      'verified'
    ],
    distinct_neighbourhoods: 239,
    neighbourhoods_with_leading_trailing_space_or_case_dupes: 0,
    neighbourhoods_in_more_than_one_group: 0
  },
  validity: {
    price_le_0: 0,
    service_fee_lt_0: 0,
    availability_365_lt_0: 370,
    availability_365_gt_365: 2350,
    minimum_nights_le_0: 10,
    minimum_nights_gt_365: 0,
    rating_outside_1_to_5: 0,
    negative_review_counts: 0,
    construction_year_outside_1800_2022: 0,
    coordinates_outside_nyc_bbox: 0,
    host_listings_count_lt_1: 0
  },
  plausibility: {
    reviews_per_month_gt_30: 10,
    service_fee_to_price_ratio_outside_15_25pct: 293,
    price_equals_dataset_mean_imputation_value: 245,
    mean_price_used: 624.7360700839849,
    zero_reviews_but_has_last_review_date: 10676,
    zero_reviews_distinct_last_review_values: [
      '2019-06-14'
    ],
    zero_reviews_distinct_reviews_per_month_values: [
      0.79
    ],
    zero_reviews_but_has_rating: 10676,
    availability_exactly_0: 12282
  },
  host_consistency_info: {
    listings_in_sample_whose_host_id_appears_once: 69303,
    distinct_host_ids: 69304
  }
}
```
</details>

### 4.2 Issues discovered

| # | Issue | Records | Evidence | Treatment |
|---|---|---:|---|---|
| 1 | `availability_365` impossible (< 0 or > 365) | 370 + 2,350 = **2,720** | min −10, max 426 | Flag `availability_out_of_range`; excluded from P1 |
| 2 | `minimum_nights` ≤ 0 | **10** | values 0 | Flag `minimum_nights_invalid`; not used by either problem |
| 3 | **Imputed price**: price equals the dataset mean (624.7360700839849) | **245** | the next most common price appears only 90 times | Flag `price_imputed_mean`; excluded from P1 |
| 4 | **Placeholder review values** for listings with 0 reviews: the *same* `last_review` (2019-06-14), the *same* `reviews_per_month` (0.79) and a rating 1–5 | **10,676** | 1 distinct date and 1 distinct rate across all of them | Set `last_review`, `per_month`, `rating` to `null`; flag `no_reviews_placeholders_nulled` |
| 5 | `reviews_per_month` > 30 (e.g. 90) | **10** | all have ≥ 156 reviews | **Retained** (flag `reviews_per_month_outlier_retained`) — large but possible for very old, popular listings; the checklist says not to delete outliers merely for being large |
| 6 | `service_fee / price` outside 15–25 % | **293** | typical ratio 20.0 % | **Retained**, flagged `service_fee_ratio_odd_retained`; fee not used in the analyses |
| 7 | `availability_365 = 0` | **12,282** | 17.7 % of rows | **Not an error** (could be fully booked or blocked); handled via a sensitivity analysis (P1-Q4) |

No duplicates, missing values, category variants, bad coordinates or broken hierarchy exist in this file — those checks were run and recorded as clean rather than inventing problems.

### 4.3 Cleaning log with counts (`scripts/03_clean.js`)

One aggregation pipeline (`$project` + `$out`) builds `listings` from `listings_raw`: it restructures documents, casts floats to ints, converts the date string to a real `Date`, converts `verified/unconfirmed` to boolean, builds the GeoJSON point and computes `qc_flags`.

| Step | Before | After |
|---|---:|---:|
| Rows | 69,305 (`listings_raw`) | 69,305 (`listings`) — **0 removed** |
| Listings with at least one flag | – | 13,268 (56,037 with none) |
| `no_reviews_placeholders_nulled` | 10,676 placeholder rows | 10,676 set to null |
| `availability_out_of_range` | 2,720 | 2,720 flagged (kept) |
| `price_imputed_mean` | 245 | 245 flagged (kept) |
| `reviews_per_month_outlier_retained` | 10 | 10 flagged (kept) |
| `service_fee_ratio_odd_retained` | 293 | 293 flagged (kept) |
| `minimum_nights_invalid` | 10 | 10 flagged (kept) |
| `neighbourhoods` reference docs | – | 239 (sum of their counts = 69,305 ✔) |

```text
{
  raw_rows: 69305,
  cleaned_rows: 69305,
  rows_removed: 0,
  neighbourhoods: 239,
  listings_with_no_flags: 56037,
  flag_counts: [
    {
      _id: 'no_reviews_placeholders_nulled',
      n: 10676
    },
    {
      _id: 'availability_out_of_range',
      n: 2720
    },
    {
      _id: 'service_fee_ratio_odd_retained',
      n: 293
    },
    {
      _id: 'price_imputed_mean',
      n: 245
    },
    {
      _id: 'reviews_per_month_outlier_retained',
      n: 10
    },
    {
      _id: 'minimum_nights_invalid',
      n: 10
    }
  ]
}
```

### 4.4 Checks repeated after cleaning (`scripts/04_validate_clean.js`)

```text
{
  rows: 69305,
  distinct_ids: 69305,
  types_ok: {
    availability_not_int: 0,
    min_nights_not_int: 0,
    reviews_count_not_int: 0,
    last_review_neither_date_nor_null: 0,
    verified_not_bool: 0
  },
  placeholders_remaining: {
    zero_reviews_with_last_review: 0,
    zero_reviews_with_rating: 0,
    reviews_with_rating_missing: 0
  },
  still_invalid_but_flagged: {
    availability_out_of_range: 2720,
    flagged: 2720,
    min_nights_le_0: 10,
    flagged_min_nights: 10
  },
  referential: {
    listings_whose_neighbourhood_missing_in_neighbourhoods: 0,
    borough_mismatch_vs_neighbourhoods: 0
  },
  sum_of_neighbourhood_listings_equals_rows: 69305
}
```

Types are consistent, no placeholders remain in the review fields, every flagged-invalid record is flagged (2,720 = 2,720; 10 = 10), and referential checks show 0 orphan neighbourhoods and 0 borough mismatches.

---

## 5. Problem 1 — where should a new host list?

| Element | Definition |
|---|---|
| **Stakeholder** | A prospective investor / new host choosing where and what type of property to list |
| **Decision** | Which borough (and neighbourhood) and which room type to list first |
| **Population** | Listings with valid availability (0–365) and a non-imputed price: **66,352** of 69,305 |
| **Period** | Snapshot of the listings calendar (≈ mid-2022); `availability_365` looks one year ahead |
| **Metric** | Per listing: `booked_nights = 365 − availability_365`; `revenue_proxy = price × booked_nights` (USD/year). Reported as **median** per group (robust to outliers) with the mean alongside |
| **Fields that make it answerable** | `location.neighbourhood_group`, `location.neighbourhood`, `room_type`, `pricing.price`, `availability_365`, `qc_flags` |
| **Threshold** | Group must have **≥ 100 listings** before it can be ranked |

Representative pipeline (P1-Q2). Stage order is deliberate:

```js
db.listings.aggregate([
  {$match: {qc_flags: {$nin: ['availability_out_of_range','price_imputed_mean']}}},       // 1. fix the population first (index-friendly)
  {$addFields: {booked: {$subtract: [365,'$availability_365']},                            // 2. derive per-listing metric
                 rev: {$multiply: ['$pricing.price', {$subtract: [365,'$availability_365']}]}}},
  {$group: {_id: {borough:'$location.neighbourhood_group', room:'$room_type'}, listings: {$sum:1},
            median_revenue_proxy: {$median: {input:'$rev', method:'approximate'}}, mean_revenue_proxy: {$avg:'$rev'}}},  // 3. aggregate
  {$match: {listings: {$gte: 100}}},                                                       // 4. threshold AFTER grouping
  {$sort: {median_revenue_proxy: -1}}, {$project: {...}}                                  // 5. rank, shape
])
```

### P1-Q1 — Population definition: counts at each filter step

**Output:**

```text
{
  all: 69305,
  valid_availability: 66585,
  valid_availability_and_real_price: 66352
}
```

**Explanation.** Shows the numerator/denominator logic of the population: 69,305 → 66,585 after removing 2,720 listings whose availability is outside 0–365 → 66,352 after removing 233 more with an imputed price (245 imputed in total; 12 of them were already excluded by the availability rule). Every later P1 query starts from `$match` on these flags, so the population is identical throughout.

### P1-Q2 — Borough x room type: n, median/mean booked nights, median price, median revenue proxy (n >= 100)

**Output:**

```text
[
  {
    listings: 13495,
    borough: 'Brooklyn',
    room_type: 'Entire home/apt',
    mean_booked_nights: 232.5,
    median_price: 628,
    median_revenue_proxy: 117844,
    mean_revenue_proxy: 144751
  },
  {
    listings: 10144,
    borough: 'Manhattan',
    room_type: 'Private room',
    mean_booked_nights: 230,
    median_price: 624,
    median_revenue_proxy: 117072,
    mean_revenue_proxy: 143714
  },
  {
    listings: 12652,
    borough: 'Brooklyn',
    room_type: 'Private room',
    mean_booked_nights: 230.9,
    median_price: 624,
    median_revenue_proxy: 115918,
    mean_revenue_proxy: 144986
  },
  {
    listings: 17347,
    borough: 'Manhattan',
    room_type: 'Entire home/apt',
    mean_booked_nights: 214,
    median_price: 623,
    median_revenue_proxy: 102434,
    mean_revenue_proxy: 133274
  },
  {
    listings: 571,
    borough: 'Manhattan',
    room_type: 'Shared room',
    mean_booked_nights: 208.7,
    median_price: 632,
    median_revenue_proxy: 99224,
    mean_revenue_proxy: 133370
  },
  {
    listings: 3628,
    borough: 'Queens',
    room_type: 'Entire home/apt',
    mean_booked_nights: 201.8,
    median_price: 628,
    median_revenue_proxy: 94555,
    mean_revenue_proxy: 127509
  },
  {
    listings: 5141,
    borough: 'Queens',
    room_type: 'Private room',
    mean_booked_nights: 198,
    median_price: 623,
    median_revenue_proxy: 87184,
    mean_revenue_proxy: 124005
  },
  {
    listings: 331,
    borough: 'Staten Island',
    room_type: 'Entire home/apt',
    mean_booked_nights: 177,
    median_price: 661,
    median_revenue_proxy: 84530,
    mean_revenue_proxy: 111517
  },
  {
    listings: 1046,
    borough: 'Bronx',
    room_type: 'Private room',
    mean_booked_nights: 178.9,
    median_price: 650,
    median_revenue_proxy: 80984,
    mean_revenue_proxy: 116986
  },
  {
    listings: 748,
    borough: 'Bronx',
    room_type: 'Entire home/apt',
    mean_booked_nights: 178.8,
    median_price: 621,
    median_revenue_proxy: 75088,
    mean_revenue_proxy: 108178
  },
  {
    listings: 512,
    borough: 'Brooklyn',
    room_type: 'Shared room',
    mean_booked_nights: 175.5,
    median_price: 647,
    median_revenue_proxy: 60579,
    mean_revenue_proxy: 113697
  },
  {
    listings: 243,
    borough: 'Queens',
    room_type: 'Shared room',
    mean_booked_nights: 162.8,
    median_price: 637,
    median_revenue_proxy: 49368,
    mean_revenue_proxy: 106563
  },
  {
    listings: 286,
    borough: 'Staten Island',
    room_type: 'Private room',
    mean_booked_nights: 150.6,
    median_price: 576,
    median_revenue_proxy: 48480,
    mean_revenue_proxy: 91696
  },
  {
    listings: 100,
    borough: 'Manhattan',
    room_type: 'Hotel room',
    mean_booked_nights: 138.3,
    median_price: 643,
    median_revenue_proxy: 36960,
    mean_revenue_proxy: 84212
  }
]
```

**Explanation.** **Pipeline order:** `$match` (population, uses the `qc_flags` index) → `$addFields` (per-listing booked nights and revenue proxy) → `$group` by borough × room type → `$match` on `listings ≥ 100` (a *post-group* filter, so it must come after `$group`) → `$sort` → `$project`. Units: nights/year and USD/year (currency assumed). The median uses `method:'approximate'`, which MongoDB requires for `$median` in `$group`; exact medians are reconciled in §6 and differ by < 0.1 %.

### P1-Q3 — Top 10 neighbourhoods for Entire home/apt by median revenue proxy (n >= 100)

**Output:**

```text
[
  {
    listings: 158,
    neighbourhood: 'Morningside Heights',
    borough: 'Manhattan',
    median_price: 670,
    mean_booked_nights: 276,
    median_revenue_proxy: 153300
  },
  {
    listings: 256,
    neighbourhood: 'Prospect Heights',
    borough: 'Brooklyn',
    median_price: 696,
    mean_booked_nights: 246,
    median_revenue_proxy: 140553
  },
  {
    listings: 404,
    neighbourhood: 'Fort Greene',
    borough: 'Brooklyn',
    median_price: 652,
    mean_booked_nights: 247.9,
    median_revenue_proxy: 137240
  },
  {
    listings: 254,
    neighbourhood: 'Sunset Park',
    borough: 'Brooklyn',
    median_price: 653,
    mean_booked_nights: 241.6,
    median_revenue_proxy: 133965
  },
  {
    listings: 454,
    neighbourhood: 'Clinton Hill',
    borough: 'Brooklyn',
    median_price: 650,
    mean_booked_nights: 246.5,
    median_revenue_proxy: 132884
  },
  {
    listings: 314,
    neighbourhood: 'Gramercy',
    borough: 'Manhattan',
    median_price: 611,
    mean_booked_nights: 239.1,
    median_revenue_proxy: 130305
  },
  {
    listings: 231,
    neighbourhood: 'Carroll Gardens',
    borough: 'Brooklyn',
    median_price: 619,
    mean_booked_nights: 252.6,
    median_revenue_proxy: 129955
  },
  {
    listings: 352,
    neighbourhood: 'Long Island City',
    borough: 'Queens',
    median_price: 678,
    mean_booked_nights: 236,
    median_revenue_proxy: 129575
  },
  {
    listings: 2514,
    neighbourhood: 'Williamsburg',
    borough: 'Brooklyn',
    median_price: 618,
    mean_booked_nights: 247.9,
    median_revenue_proxy: 129212
  },
  {
    listings: 372,
    neighbourhood: 'Flatbush',
    borough: 'Brooklyn',
    median_price: 669,
    mean_booked_nights: 239,
    median_revenue_proxy: 128940
  }
]
```

**Explanation.** Same pipeline restricted to Entire home/apt and grouped by neighbourhood; n ≥ 100 keeps 'median of a few listings' out of the ranking. Rankings between adjacent neighbourhoods are close (153k → 129k across ten places) and no significance test was run, so treat the list as a shortlist, not a strict order.

### P1-Q4 — Sensitivity: same table but EXCLUDING availability_365 = 0 (calendar may be blocked, not booked)

**Output:**

```text
[
  {
    listings: 10988,
    borough: 'Brooklyn',
    room_type: 'Entire home/apt',
    median_revenue_proxy: 98963
  },
  {
    listings: 8014,
    borough: 'Manhattan',
    room_type: 'Private room',
    median_revenue_proxy: 91638
  },
  {
    listings: 9715,
    borough: 'Brooklyn',
    room_type: 'Private room',
    median_revenue_proxy: 87603
  },
  {
    listings: 14426,
    borough: 'Manhattan',
    room_type: 'Entire home/apt',
    median_revenue_proxy: 83973
  },
  {
    listings: 3158,
    borough: 'Queens',
    room_type: 'Entire home/apt',
    median_revenue_proxy: 80634
  },
  {
    listings: 306,
    borough: 'Staten Island',
    room_type: 'Entire home/apt',
    median_revenue_proxy: 72592
  }
]
```

**Explanation.** Sensitivity: `availability_365 = 0` (12,282 listings) may mean *fully booked* or *calendar blocked by the host*. Dropping them lowers every figure (as expected) but the order of the top four groups is unchanged, so the headline does not depend on how zeros are interpreted.

### P1-Q5 — Spread check: is the borough ranking driven by price or by booked nights? (Entire home/apt)

**Output:**

```text
[
  {
    listings: 13495,
    borough: 'Brooklyn',
    mean_price: 627,
    mean_booked_nights: 232.5
  },
  {
    listings: 17347,
    borough: 'Manhattan',
    mean_price: 623,
    mean_booked_nights: 214
  },
  {
    listings: 3628,
    borough: 'Queens',
    mean_price: 628,
    mean_booked_nights: 201.8
  },
  {
    listings: 748,
    borough: 'Bronx',
    mean_price: 627,
    mean_booked_nights: 178.8
  },
  {
    listings: 331,
    borough: 'Staten Island',
    mean_price: 637,
    mean_booked_nights: 177
  }
]
```

**Explanation.** Decomposition: mean price for Entire home/apt is almost identical across boroughs (USD 623–637), so differences in the revenue proxy come almost entirely from booked nights (232.5 in Brooklyn vs 177 in Staten Island). Price therefore carries almost no location signal in this dataset (see limitations).

![Problem 1 chart](images/chart_p1_revenue_proxy.png)

### Interpretation — Problem 1

**Finding.** Among groups with ≥ 100 listings, the highest median revenue proxy is Brooklyn Entire home/apt (≈ USD 118k/yr, n = 13,495), Manhattan Private room (≈ 117k, n = 10,144) and Brooklyn Private room (≈ 116k, n = 12,652); Manhattan Entire home/apt follows (≈ 102k). Queens, Bronx and Staten Island are lower, and within every borough Shared and Hotel rooms rank below Entire and Private rooms (Manhattan Shared rooms, n = 571, are the strongest of them at ≈ 99k). The top three are within ~2 % of each other (exact medians 117,895 and 117,096 for the first two) and should be treated as **tied**.

**Business meaning.** In this dataset the differences are driven by *how many nights a listing is not available* (booked-nights proxy), not by price: mean price is USD 623–637 in every borough (P1-Q5). So location and room type affect expected utilisation, while price level is similar everywhere.

**Supported recommendation.** A new host should prefer Brooklyn (entire home or private room) or Manhattan private rooms over Queens, Bronx and Staten Island, and avoid Shared/Hotel rooms (lower than the other room types within each borough); the sensitivity run (P1-Q4) leaves the order of the top four groups unchanged. Among neighbourhoods, Morningside Heights, Prospect Heights and Fort Greene head the Entire home/apt list, but with n of 158–404 and no significance testing, use it as a shortlist to investigate, not a ranking to act on blindly.

**Observation vs assumption.** *Observed:* the group statistics above. *Assumed:* that unavailable nights are booked nights, that price is the realised nightly rate, and that currency is USD. *Not claimed:* that location or room type **causes** higher utilisation.

---

## 6. Problem 2 — commercial concentration of entire-home supply

| Element | Definition |
|---|---|
| **Stakeholder** | City housing / short-term-rental regulator |
| **Decision** | Which boroughs and neighbourhoods to prioritise for enforcement review of professionally operated whole-home rentals |
| **Population** | All **Entire home/apt** listings: **37,212** (none excluded; the relevant fields have no flagged problems) |
| **Period** | Same snapshot (≈ mid-2022) |
| **Metric** | **Commercial share** = (Entire home/apt listings whose host has **≥ 3** listings) ÷ (all Entire home/apt listings in the same area). Numerator = 7,224 citywide, denominator = 37,212 → 19.4 % |
| **Fields that make it answerable** | `room_type`, `host.listings_count`, `location.neighbourhood_group`, `location.neighbourhood` |
| **Thresholds** | Neighbourhood must have **≥ 100 entire homes** to be ranked (95 % margin of error ≤ ±9.8 pp); "commercial" = **≥ 3 listings** by convention, with sensitivity at ≥ 2, 5, 10 |

Representative pipeline (P2-Q3):

```js
db.listings.aggregate([
  {$match: {room_type: 'Entire home/apt'}},                                                   // population
  {$group: {_id: {n:'$location.neighbourhood', b:'$location.neighbourhood_group'}, entire_homes: {$sum:1},
            commercial: {$sum: {$cond: [{$gte:['$host.listings_count',3]}, 1, 0]}}}},     // numerator & denominator together
  {$match: {entire_homes: {$gte: 100}}},                                                    // threshold after grouping
  {$addFields: {p: {$divide:['$commercial','$entire_homes']}}},                              // rate
  {$addFields: {moe_pp: {$multiply:[196, {$sqrt: {$divide:[{$multiply:['$p',{$subtract:[1,'$p']}]}, '$entire_homes']}}}]}}},
  {$sort: {p: -1}}, {$limit: 10}, {$project: {...}}
])
```

### P2-Q1 — Population: Entire home/apt listings (no qc exclusions needed: host.listings_count and room_type have no flagged problems)

**Output:**

```text
{
  all_listings: 69305,
  entire_home: 37212,
  entire_home_commercial: 7224
}
```

**Explanation.** Denominator = 37,212 entire homes; numerator = 7,224 whose host has ≥ 3 listings (19.4 %). No qc-flagged rows are excluded because none of the flags touches `room_type` or `host.listings_count`.

### P2-Q2 — Commercial share by borough

**Output:**

```text
[
  {
    entire_homes: 18248,
    commercial: 4825,
    borough: 'Manhattan',
    share_pct: 26.44
  },
  {
    entire_homes: 762,
    commercial: 158,
    borough: 'Bronx',
    share_pct: 20.73
  },
  {
    entire_homes: 340,
    commercial: 70,
    borough: 'Staten Island',
    share_pct: 20.59
  },
  {
    entire_homes: 3724,
    commercial: 651,
    borough: 'Queens',
    share_pct: 17.48
  },
  {
    entire_homes: 14138,
    commercial: 1520,
    borough: 'Brooklyn',
    share_pct: 10.75
  }
]
```

**Explanation.** `$group` computes numerator (`$sum` of `$cond`) and denominator (count) together, then `$addFields` derives the percentage — dividing before grouping would average per-listing ratios incorrectly. Manhattan 26.4 % is more than double Brooklyn 10.8 %.

### P2-Q3 — Top 10 neighbourhoods by commercial share (denominator >= 100 entire homes) with 95% margin of error

**Output:**

```text
[
  {
    entire_homes: 699,
    commercial: 419,
    neighbourhood: 'Financial District',
    borough: 'Manhattan',
    share_pct: 59.9,
    margin_of_error_pp: 3.6
  },
  {
    entire_homes: 534,
    commercial: 308,
    neighbourhood: 'Murray Hill',
    borough: 'Manhattan',
    share_pct: 57.7,
    margin_of_error_pp: 4.2
  },
  {
    entire_homes: 203,
    commercial: 109,
    neighbourhood: 'Theater District',
    borough: 'Manhattan',
    share_pct: 53.7,
    margin_of_error_pp: 6.9
  },
  {
    entire_homes: 211,
    commercial: 107,
    neighbourhood: 'Flushing',
    borough: 'Queens',
    share_pct: 50.7,
    margin_of_error_pp: 6.7
  },
  {
    entire_homes: 1590,
    commercial: 790,
    neighbourhood: 'Midtown',
    borough: 'Manhattan',
    share_pct: 49.7,
    margin_of_error_pp: 2.5
  },
  {
    entire_homes: 135,
    commercial: 53,
    neighbourhood: 'Little Italy',
    borough: 'Manhattan',
    share_pct: 39.3,
    margin_of_error_pp: 8.2
  },
  {
    entire_homes: 488,
    commercial: 169,
    neighbourhood: 'Kips Bay',
    borough: 'Manhattan',
    share_pct: 34.6,
    margin_of_error_pp: 4.2
  },
  {
    entire_homes: 1709,
    commercial: 568,
    neighbourhood: "Hell's Kitchen",
    borough: 'Manhattan',
    share_pct: 33.2,
    margin_of_error_pp: 2.2
  },
  {
    entire_homes: 194,
    commercial: 63,
    neighbourhood: 'Tribeca',
    borough: 'Manhattan',
    share_pct: 32.5,
    margin_of_error_pp: 6.6
  },
  {
    entire_homes: 884,
    commercial: 282,
    neighbourhood: 'Lower East Side',
    borough: 'Manhattan',
    share_pct: 31.9,
    margin_of_error_pp: 3.1
  }
]
```

**Explanation.** Threshold: **≥ 100 entire homes** per neighbourhood. For a proportion the worst-case 95 % margin of error at n = 100 is ±9.8 pp (at n = 30 it would be ±17.9 pp); 100 keeps 61 neighbourhoods while limiting noise. `margin_of_error_pp = 196 × √(p(1−p)/n)` is computed inside the pipeline. The top five have lower bounds above 43 %, clearly above the 10th place (31.9 %), but ranks within the top five overlap each other, so order among them should not be over-read.

### P2-Q4 — How many neighbourhoods qualify (>=100 entire homes), and how many were excluded by the threshold?

**Output:**

```text
[
  {
    neighbourhoods_total: 232,
    qualifying_ge_100: 61,
    listings_in_excluded_neighbourhoods: 3679
  }
]
```

**Explanation.** Transparency about the threshold: only 61 of 232 neighbourhoods qualify, and 3,679 entire-home listings (9.9 %) sit in the excluded small neighbourhoods and are not represented in the neighbourhood ranking (they remain in the borough figures).

### P2-Q5 — Sensitivity to the definition of "commercial" (host listings >= 2, 3, 5, 10) by borough

**Output:**

```text
[
  {
    borough: 'Manhattan',
    entire_homes: 18248,
    pct_ge2: 33.7,
    pct_ge3: 26.4,
    pct_ge5: 21.8,
    pct_ge10: 18.3
  },
  {
    borough: 'Bronx',
    entire_homes: 762,
    pct_ge2: 32.9,
    pct_ge3: 20.7,
    pct_ge5: 8.9,
    pct_ge10: 3.9
  },
  {
    borough: 'Staten Island',
    entire_homes: 340,
    pct_ge2: 32.9,
    pct_ge3: 20.6,
    pct_ge5: 8.8,
    pct_ge10: 0.3
  },
  {
    borough: 'Queens',
    entire_homes: 3724,
    pct_ge2: 34,
    pct_ge3: 17.5,
    pct_ge5: 7.1,
    pct_ge10: 1.3
  },
  {
    borough: 'Brooklyn',
    entire_homes: 14138,
    pct_ge2: 25.2,
    pct_ge3: 10.8,
    pct_ge5: 3.9,
    pct_ge10: 1.6
  }
]
```

**Explanation.** Sensitivity to the definition of 'commercial'. Manhattan is highest at ≥ 3, ≥ 5 and ≥ 10, but at ≥ 2 Queens (34.0 %) narrowly passes Manhattan (33.7 %), and Bronx/Staten Island fall to ~9 % at ≥ 5. The borough *ranking* is therefore stable only for the stricter definitions.

### P2-Q6 — Share of ALL listings by room type that are commercial (context; $lookup to neighbourhoods reference table for a borough check)

**Output:**

```text
[
  {
    listings: 115,
    commercial: 93,
    borough_mismatch: 0,
    room_type: 'Hotel room',
    share_pct: 80.87
  },
  {
    listings: 1470,
    commercial: 739,
    borough_mismatch: 0,
    room_type: 'Shared room',
    share_pct: 50.27
  },
  {
    listings: 30508,
    commercial: 9657,
    borough_mismatch: 0,
    room_type: 'Private room',
    share_pct: 31.65
  },
  {
    listings: 37212,
    commercial: 7224,
    borough_mismatch: 0,
    room_type: 'Entire home/apt',
    share_pct: 19.41
  }
]
```

**Explanation.** Context across room types, plus a `$lookup` to the `neighbourhoods` reference collection as a relationship check: `borough_mismatch = 0` in every group, confirming each neighbourhood belongs to exactly one borough. Hotel rooms (115 listings) are 81 % multi-listing hosts, as expected.

![Problem 2 chart](images/chart_p2_commercial_share.png)

### Interpretation — Problem 2

**Finding.** Citywide, 19.4 % of entire-home listings belong to hosts with ≥ 3 listings. By borough Manhattan is highest (26.4 %), then Bronx (20.7 %), Staten Island (20.6 %), Queens (17.5 %) and Brooklyn lowest (10.8 %). The hot spots are Financial District (59.9 % ± 3.6), Murray Hill (57.7 % ± 4.2), Theater District (53.7 % ± 6.9), Flushing, Queens (50.7 % ± 6.7) and Midtown (49.7 % ± 2.5).

**Business meaning.** Multi-listing operators are concentrated in Midtown/Downtown Manhattan, i.e. whole-home supply there is far more likely to be professionally run than in Brooklyn.

**Supported recommendation.** Prioritise review resources on the Manhattan cluster (Financial District, Murray Hill, Theater District, Midtown). Flushing is the one non-Manhattan neighbourhood in the top five and merits a look. Bronx and Staten Island percentages rest on small bases (762 and 340 entire homes) and change sharply with the definition (P2-Q5), so do not target them on this evidence alone.

**Observation vs assumption.** *Observed:* shares and margins of error. *Assumed:* that `host.listings_count ≥ 3` is a reasonable proxy for commercial operation (it is a convention, not a legal definition). *Not claimed:* that these listings are illegal, that hosts with ≥ 3 listings are the same people across neighbourhoods, or that concentration causes any housing outcome.

---

## 7. Verification and reconciliation

`scripts/07_reconcile.py` recomputes the key numbers **independently from the source CSV with pandas** and compares them with the MongoDB results (real output):

```text
Check                                                                                |  Source CSV (pandas) |          MongoDB | Result
Total rows                                                                           |                69305 |            69305 | PASS
Rows with availability outside 0-365                                                 |                 2720 |             2720 | PASS
Rows with imputed price                                                              |                  245 |              245 | PASS
P1 population size                                                                   |                66352 |            66352 | PASS
P1 groups (borough x room type)                                                      |                   18 |               18 | PASS
P1 sum of group sizes                                                                |                66352 |            66352 | PASS
P1 max |mean revenue proxy diff| over all groups                                     |                    0 |              0.0 | PASS
P1 EXACT median revenue proxy Brooklyn / Entire home/apt (Mongo showed approximate)  |               117895 |    see 05 output | INFO
P1 EXACT median revenue proxy Manhattan / Private room (Mongo showed approximate)    |               117096 |    see 05 output | INFO
P1 EXACT median revenue proxy Manhattan / Entire home/apt (Mongo showed approximate) |               102410 |    see 05 output | INFO
P2 entire homes                                                                      |                37212 |            37212 | PASS
P2 commercial entire homes (host listings >= 3)                                      |                 7224 |             7224 | PASS
P2 max |borough share diff| (pct points)                                             |                    0 | 3.552713678800501e-15 | PASS
P2 qualifying neighbourhoods (>=100)                                                 |                   61 |               61 | PASS
P2 top neighbourhood share % (Financial District)                                    |                 59.9 |             59.9 | PASS
P2 top-1 neighbourhood name                                                          |   Financial District | Financial District | PASS
```

All count and share checks match exactly. Two additional reconciliations:

* **P1 population arithmetic:** 69,305 − 2,720 (availability) = 66,585; 66,585 − 233 (imputed price not already excluded) = 66,352 = pandas population ✔.
* **Median caveat:** MongoDB's `$median` inside `$group` is *approximate* (a requirement of the operator). Exact medians from pandas differ by < 0.1 % (Brooklyn Entire home/apt 117,895 vs 117,844; Manhattan Private room 117,096 vs 117,072; Manhattan Entire home/apt 102,410 vs 102,434). Means reconcile to 1e-6.

## 8. Limitations across both problems

* **Provenance unverified.** The source and licence are not stated in the file (see §1 — complete it).
* **Heavily regular / possibly synthetic or imputed data.** Prices are almost uniformly distributed between 50 and 1,200 and nearly identical across boroughs and room types; 245 prices and 10,676 sets of review fields were placeholders. Any real-world conclusion drawn from price patterns is weak.
* **Availability is not occupancy.** `365 − availability_365` counts days that are unavailable, whether booked or blocked by the host. P1-Q4 tests one aspect of this but cannot remove it.
* **Revenue proxy ignores** fees, taxes, vacancy between stays, costs and the variability of price over the year.
* **`host.listings_count` is a platform-level attribute.** Within this sample almost every `host_id` occurs once (69,303 of 69,305 listings), so the count cannot be verified from the rows themselves.
* **Snapshot only.** One point in time (≈ mid-2022); no trend or seasonality.
* **Approximate medians; no significance tests** between neighbouring ranks in P1; association only, no causal claims.

## 9. How to reproduce

```bash
cd assignment2
pip install pandas pymongo
python3 scripts/00_load_raw.py                       # CSV -> airbnb_a2.listings_raw
#   (or: mongoimport --db airbnb_a2 --collection listings_raw --type csv --headerline --file data/airbnb_nyc_clean.csv)
mongosh --quiet airbnb_a2 --file scripts/02_validate_raw.js
mongosh --quiet airbnb_a2 --file scripts/03_clean.js
mongosh --quiet airbnb_a2 --file scripts/04_validate_clean.js
mongosh --quiet airbnb_a2 --file scripts/05_problem1.js
mongosh --quiet airbnb_a2 --file scripts/06_problem2.js
python3 scripts/07_reconcile.py
```

Or skip steps 0–3 and import the cleaned data directly (note: `listings.json` is ~55 MB):

```bash
mongoimport --db airbnb_a2 --collection listings --jsonArray --file data/listings.json
mongoimport --db airbnb_a2 --collection neighbourhoods --jsonArray --file data/neighbourhoods.json
```

```text
assignment2/
├── README.md, IMAGES.md
├── data/  airbnb_nyc_clean.csv (source) · listings.json · neighbourhoods.json · listings_sample_200.json
├── scripts/  00_load_raw.py · 02..07
├── outputs/  *.json (real output of each run, structured JSON)
└── images/   charts + rendered outputs
```
