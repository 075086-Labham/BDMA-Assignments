# Assignment 1 — MongoDB Basics & Data Preparation (Retail)

> **Author:** Labham Jain (lj) · **Domain:** retail chain (stores, customers, products, orders) · **Database:** `retail_a1` · **Data:** 100 % **SYNTHETIC** (seed `075086`)
> All outputs below were produced by running the scripts in `scripts/` against a real **MongoDB 7.0.50** server with **mongosh**. Nothing in this file was typed by hand from memory: the numbers are read from the saved outputs.
> Screenshot-style renderings of every output are in [`IMAGES.md`](IMAGES.md) (folder `images/`).

## Contents
1. [Creating the data](#1-creating-the-data)
2. [Entities, identifiers and relationships](#2-entities-identifiers-and-relationships)
3. [Sample documents](#3-sample-documents)
4. [Data dictionary](#4-data-dictionary)
5. [Validation and cleaning](#5-validation-and-cleaning)
6. [MongoDB commands and query outputs](#6-mongodb-commands-and-query-outputs)
7. [How to reproduce](#7-how-to-reproduce)
8. [Repository layout](#8-repository-layout)

---

## 1. Creating the data

**What one document represents**

| Collection | One document = |
|---|---|
| `stores` | one physical store |
| `customers` | one registered customer account |
| `products` | one sellable product (SKU) |
| `orders` | one customer order (a basket) placed at one store on one date; its order lines are embedded |

**How the dataset was created.** `scripts/generate_data.py` creates the data with Python's `random` module and the fixed seed **075086** (written `75086` in code, because Python 3 does not accept a leading zero in an integer literal), so it is exactly reproducible. It is **synthetic**: no real customers, stores or sales are represented, and the figures (INR, 2023-01-01 → 2024-12-30) say nothing about a real retailer.

**Generation rules**

| Item | Rule |
|---|---|
| Stores | 8 stores in 8 Indian cities, region North/South/East/West |
| Products | 120 = 6 categories × 20; price drawn uniformly from a category range (e.g. Grocery 20–400, Electronics 500–60,000); cost = 55–85 % of price |
| Customers | 500 customers, home city = a store city, join date within 2021-01-01 → ~2023-06; tier Bronze/Silver/Gold with weights 6:3:1 |
| Orders | 3,000 orders, random customer/store, date in 2023–2024, 1–5 lines (weights 35/30/20/10/5), qty 1–4, status Delivered/Cancelled/Returned (88/7/5 %), payment Card/UPI/Cash/Wallet |
| Order total | exactly the sum of `qty × unit_price` over the lines (before fault injection) |

**Deliberately injected faults.** A clean synthetic file would give nothing to validate, so the generator *injects* typical data-quality faults **after** generating correct data. They are synthetic faults, not real observations, and each injection is counted in `data/injection_manifest.json`:

```json
{
 "duplicate_orders_exact": 25,
 "duplicate_customers_same_email": 12,
 "category_variants": 12,
 "payment_variants": 60,
 "status_variants": 30,
 "order_total_as_string": 40,
 "qty_as_string": 30,
 "missing_email": 35,
 "missing_loyalty_tier": 20,
 "missing_payment_method": 18,
 "qty_nonpositive": 15,
 "negative_unit_price": 4,
 "future_order_date": 14,
 "date_wrong_format_dd/mm/yyyy": 16,
 "future_joined_date": 10,
 "orphan_customer_id": 20,
 "orphan_store_id": 12,
 "orphan_product_id": 17,
 "order_total_mismatch": 22
}
```

*(Injections are random samples, so a few records received two faults; the validation counts in §5 are what was actually **detected**, and are the authoritative numbers.)*

---

## 2. Entities, identifiers and relationships

```mermaid
erDiagram
    STORES    ||--o{ ORDERS : "store_id"
    CUSTOMERS ||--o{ ORDERS : "customer_id"
    ORDERS    ||--|{ ORDER_LINES : "embedded array lines[]"
    PRODUCTS  ||--o{ ORDER_LINES : "product_id"
    STORES    { string store_id PK }
    CUSTOMERS { string customer_id PK }
    PRODUCTS  { string product_id PK }
    ORDERS    { string order_id PK
                 string customer_id FK
                 string store_id FK }
    ORDER_LINES { string product_id FK
                   int qty
                   double unit_price }
```

| Relationship | Cardinality | Implemented as | Why |
|---|---|---|---|
| order → order lines | 1 : 1..5 | **Embedded** array `orders.lines[]` | Lines have no meaning outside their order, are always read together with it, and are bounded (≤ 5). One read returns the whole basket; the order total can be validated inside one document. |
| order → customer | N : 1 | **Referenced** (`customer_id`) | Customers are shared by many orders and change independently (tier, city). Embedding would duplicate and risk inconsistent copies. |
| order → store | N : 1 | **Referenced** (`store_id`) | Small, shared reference data. |
| order line → product | N : 1 | **Referenced** (`lines.product_id`) | Products are shared and re-priced; the line keeps a **snapshot** of `unit_price` at the time of sale (a deliberate, documented duplication) so history is not rewritten when a product price changes. |

Identifiers: `S01…S08`, `C0001…C0500`, `P001…P120`, `O00001…O03000`. Unique indexes enforce them on the cleaned collections.

---

## 3. Sample documents

```text
{
  store_id: 'S01',
  city: 'Delhi',
  region: 'North',
  opened: '2014-03-01'
}
{
  customer_id: 'C0042',
  name: 'Ishaan Joshi',
  email: 'user42@example.com',
  city: 'Jaipur',
  joined: ISODate('2022-09-27T00:00:00.000Z'),
  loyalty_tier: 'Gold'
}
{
  product_id: 'P081',
  name: 'Beauty Item 1',
  category: 'Beauty',
  unit_price: 2944.57,
  cost: 2475.81
}
{
  order_id: 'O00211',
  customer_id: 'C0086',
  store_id: 'S04',
  order_date: ISODate('2023-01-16T00:00:00.000Z'),
  payment_method: 'Card',
  status: 'Delivered',
  lines: [
    {
      product_id: 'P089',
      qty: 4,
      unit_price: 1431.04,
      line_total: 5724.16
    },
    {
      product_id: 'P033',
      qty: 4,
      unit_price: 57935.1,
      line_total: 231740.4
    }
  ],
  order_total: 237464.56
}
```

---

## 4. Data dictionary

**stores**

| Field | Type | Meaning | Allowed values | Missing valid? |
|---|---|---|---|---|
| `store_id` | string | Store identifier (PK) | `S01`–`S08` | No |
| `city` | string | City of the store | 8 listed cities | No |
| `region` | string | Sales region | North, South, East, West | No |
| `opened` | string `YYYY-MM-DD` | Opening date | 2010–2020 | No |

**customers**

| Field | Type | Meaning / unit | Allowed values | Missing valid? |
|---|---|---|---|---|
| `customer_id` | string | Customer identifier (PK) | `C0001`… | No |
| `name` | string | Full name (synthetic) | free text | No |
| `email` | string \| null | Contact email (synthetic `@example.com`) | valid-looking email | **Yes** — customer may not have given one; kept as `null` |
| `city` | string | Home city | one of the store cities | No |
| `joined` | date \| null | Registration date | ≤ today (2026-12-18) | Yes — `null` when the source date was in the future (invalid and unrecoverable) |
| `loyalty_tier` | string | Loyalty programme tier | Bronze, Silver, Gold, **Unassigned** | No after cleaning (missing → `Unassigned`) |

**products**

| Field | Type | Meaning / unit | Allowed values | Missing valid? |
|---|---|---|---|---|
| `product_id` | string | SKU identifier (PK) | `P001`–`P120` | No |
| `name` | string | Product name | free text | No |
| `category` | string | Product category | Grocery, Electronics, Clothing, Home, Beauty, Toys | No |
| `unit_price` | double | Current selling price, **INR** | > 0 | No |
| `cost` | double | Unit cost, INR | > 0 | No |

**orders**

| Field | Type | Meaning / unit | Allowed values | Missing valid? |
|---|---|---|---|---|
| `order_id` | string | Order identifier (PK) | `O00001`… | No |
| `customer_id` | string | FK → customers | existing id | No |
| `store_id` | string | FK → stores | existing id | No |
| `order_date` | date | Date order placed | 2023-01-01 … today | No |
| `payment_method` | string | Payment type | Card, UPI, Cash, Wallet, **Unknown** | No after cleaning (missing → `Unknown`) |
| `status` | string | Order status | Delivered, Cancelled, Returned | No |
| `lines[]` | array of objects | Embedded order lines (1–5) | see below | No |
| `lines[].product_id` | string | FK → products | existing id | No |
| `lines[].qty` | int | Units bought | ≥ 1 | No |
| `lines[].unit_price` | double | Price per unit at time of sale, INR | > 0 | No |
| `lines[].line_total` | double | `qty × unit_price`, INR | = qty × unit_price | No |
| `order_total` | double | Sum of `line_total`, INR | = Σ line_total | No |

---

## 5. Validation and cleaning

The same validation suite (`scripts/checks.js`) was run **before** cleaning (on `*_raw`) and **after** (on the cleaned collections). Raw data is never modified; cleaned data is written to new collections.

### 5.1 Validation output — BEFORE cleaning (`02_validate_before.js`)

```text
{
  row_counts: {
    stores: 8,
    customers: 512,
    products: 120,
    orders: 3025
  },
  duplicate_order_ids: 25,
  surplus_duplicate_order_rows: 25,
  duplicate_customers_by_name_city_joined: 12,
  duplicate_customer_ids: 0,
  missing: {
    customers_email: 35,
    customers_loyalty_tier: 20,
    orders_payment_method: 18
  },
  type_issues: {
    order_total_not_numeric: 40,
    line_qty_not_numeric: 30
  },
  product_category_not_in_allowed_list: 12,
  distinct_product_categories: 10,
  payment_not_in_allowed_list: 60,
  status_not_in_allowed_list: 30,
  invalid_ranges: {
    line_qty_le_0: 15,
    product_unit_price_le_0: 4
  },
  dates: {
    order_date_wrong_format: 16,
    order_date_after_today_2026_12_18: 14,
    customer_joined_in_future: 10
  },
  broken_references: {
    orders_with_unknown_customer: 20,
    orders_with_unknown_store: 12,
    orders_with_unknown_product: 17
  },
  orders_total_not_equal_sum_of_lines: 37
}
```

### 5.2 Cleaning log (`03_clean.js`) — what was found, what was done, counts

| Check | Found (raw) | Action taken | Reason / assumption | After |
|---|---:|---|---|---:|
| Duplicate order rows (same `order_id`) | 25 | Kept first, removed the rest | Exact duplicates add no information | 0 |
| Duplicate customers (same name+city+joined, new id) | 12 | Kept the lowest `customer_id`, removed the rest | The duplicates were not referenced by any order, so no re-pointing was needed | 0 |
| Category spelling variants (`electronics`, `Groceries`, `Clothes`…) | 12 products (10 distinct values) | Mapped to the 6 canonical categories | Case/plural variants of the same category | 0 (6 distinct) |
| Payment-method variants (`card`, `UPI `, `Upi`…) | 60 | Trimmed + mapped to canonical value (59 normalised) | Same meaning. The difference (1) is a faulty row that was the *second copy* of a duplicated order and was removed with the duplicate | 0 |
| Status variants (`delivered`, `canceled`…) | 30 | Mapped to Delivered/Cancelled/Returned | Same meaning | 0 |
| `order_total` stored as string | 40 | Cast to number (39 cast; 1 was in a removed duplicate copy) | Type consistency | 0 |
| `lines.qty` stored as string | 30 | Cast to int | Type consistency | 0 |
| Missing `payment_method` | 18 | Set to `Unknown` | Missing is not guessed; explicit category keeps the order | 0 |
| Missing `loyalty_tier` | 20 | Set to `Unassigned` | As above | 0 |
| Missing `email` | 35 | **Retained as `null`** | Missing email is *valid* (dictionary) | 35 (valid) |
| Dates as `dd/mm/yyyy` | 16 | Re-formatted and converted to `Date` | The injected format is always `dd/mm/yyyy` (exact regex), so conversion is deterministic here; a real file with mixed formats would need a per-source rule | 0 |
| Order date in the future (2031-03-15) | 14 | **Quarantined** (`orders_quarantine`) | True date unknown; guessing would bias time analysis | 0 |
| Customer `joined` in the future | 10 | Set to `null` | Date unrecoverable; the customer record itself is valid | 0 |
| Quantity ≤ 0 | 15 | **Quarantined** | Cannot know the true quantity | 0 |
| Negative `unit_price` (products) | 4 | Made positive (`abs`) | Sign error; order lines still carry the correct positive snapshot price, so the fix is verifiable | 0 |
| Orders with unknown customer | 20 detected / 19 quarantined | **Quarantined** | Broken foreign key. Verified: order `O01364` had two raw rows; its faulty copy was the second one, so de-duplication (keep first-seen) kept the valid copy | 0 |
| Orders with unknown store | 12 | **Quarantined** | Broken foreign key | 0 |
| Orders with unknown product in a line | 17 | **Quarantined** | Broken foreign key | 0 |
| `order_total` ≠ Σ lines | 37 | 22 recomputed from lines; the other 15 were already quarantined (qty ≤ 0) | Lines are the source of truth (verified: all 15 remaining mismatches are in quarantine) | 0 |

**Row counts before → after**

| Collection | Raw | Cleaned | Quarantined | Explanation |
|---|---:|---:|---:|---|
| stores | 8 | 8 | – | no issues |
| customers | 512 | 500 | – | 12 duplicates removed |
| products | 120 | 120 | – | values repaired, none removed |
| orders | 3,025 | 2,925 | 75 | 3,025 − 25 duplicates = 3,000; 3,000 − 75 quarantined = 2,925 ✔ |

Raw script output:

```text
{
  'products.category_normalised': 12,
  'products.negative_price_made_positive': 4,
  'customers.email_missing_retained_as_null': 35,
  'customers.loyalty_tier_missing_set_Unassigned': 20,
  'customers.future_joined_set_null': 10,
  'customers.duplicate_removed': 12,
  'orders.line_qty_cast_to_int': 30,
  'orders.payment_missing_set_Unknown': 18,
  'orders.order_total_cast_to_number': 39,
  'orders.date_reformatted_dd/mm/yyyy': 16,
  'orders.status_normalised': 30,
  'orders.payment_normalised': 59,
  'orders.quarantined_reason.unknown_customer': 19,
  'orders.quarantined_reason.unknown_product': 17,
  'orders.quarantined_reason.future_order_date': 14,
  'orders.total_recomputed_from_lines': 22,
  'orders.quarantined_reason.non_positive_qty': 15,
  'orders.quarantined_reason.unknown_store': 12,
  'orders.exact_duplicate_removed': 25,
  'orders.quarantined_total': 75,
  final_counts: {
    stores: 8,
    customers: 500,
    products: 120,
    orders: 2925,
    orders_quarantine: 75
  }
}
Indexes + $jsonSchema validator applied to orders
```

### 5.3 Validation output — AFTER cleaning (`04_validate_after.js`)

```text
{
  row_counts: {
    stores: 8,
    customers: 500,
    products: 120,
    orders: 2925
  },
  duplicate_order_ids: 0,
  surplus_duplicate_order_rows: 0,
  duplicate_customers_by_name_city_joined: 0,
  duplicate_customer_ids: 0,
  missing: {
    customers_email: 35,
    customers_loyalty_tier: 0,
    orders_payment_method: 0
  },
  type_issues: {
    order_total_not_numeric: 0,
    line_qty_not_numeric: 0
  },
  product_category_not_in_allowed_list: 0,
  distinct_product_categories: 6,
  payment_not_in_allowed_list: 0,
  status_not_in_allowed_list: 0,
  invalid_ranges: {
    line_qty_le_0: 0,
    product_unit_price_le_0: 0
  },
  dates: {
    order_date_not_a_date_type: 0,
    order_date_after_today_2026_12_18: 0,
    customer_joined_in_future: 0
  },
  broken_references: {
    orders_with_unknown_customer: 0,
    orders_with_unknown_store: 0,
    orders_with_unknown_product: 0
  },
  orders_total_not_equal_sum_of_lines: 0
}
```

Every fault counter is now **0**. The only non-zero "missing" count is `customers_email = 35`, which is intentionally retained because missing email is a valid state in the data dictionary. The cleaned `orders` collection also has a `$jsonSchema` validator and unique indexes (see end of `03_clean.js`), demonstrated in Q12.

![Before vs after](images/chart_before_after.png)

---

## 6. MongoDB commands and query outputs

Creation and insertion (`01_load_raw.js`):

```js
const fs = require('fs');
const dbn = db.getSiblingDB('retail_a1');
dbn.dropDatabase();
for (const c of ['stores','customers','products','orders']) {
  const docs = JSON.parse(fs.readFileSync(`../data/raw/${c}.json`, 'utf8'));
  dbn.getCollection(c + '_raw').insertMany(docs);
}
```

```text
stores_raw inserted: 8
customers_raw inserted: 512
products_raw inserted: 120
orders_raw inserted: 3025

Collections now in retail_a1:
[
  'customers_raw',
  'stores_raw',
  'products_raw',
  'orders_raw'
]
```

The full, runnable query file is `scripts/05_queries.js`. Each query is shown with its **real output** and an explanation.

### Q1 FILTER: delivered UPI orders at store S03 in 2024 (count)

**Output (real mongosh run):**

```text
45
```

**Explanation.** A compound filter on four fields including a date range. `countDocuments` returns only the number, so no documents travel to the client. Dates are real `Date` values after cleaning, so range operators work (they would not on `dd/mm/yyyy` strings).

### Q2 FILTER + PROJECTION + SORT + LIMIT: 5 most valuable Delivered orders

**Output (real mongosh run):**

```text
[
  {
    order_id: 'O01079',
    customer_id: 'C0320',
    order_date: ISODate('2023-06-20T00:00:00.000Z'),
    order_total: 457112.65
  },
  {
    order_id: 'O00876',
    customer_id: 'C0416',
    order_date: ISODate('2024-06-12T00:00:00.000Z'),
    order_total: 454753.47
  },
  {
    order_id: 'O01080',
    customer_id: 'C0473',
    order_date: ISODate('2024-11-06T00:00:00.000Z'),
    order_total: 381941.13
  },
  {
    order_id: 'O02895',
    customer_id: 'C0427',
    order_date: ISODate('2024-03-24T00:00:00.000Z'),
    order_total: 356417.12
  },
  {
    order_id: 'O01410',
    customer_id: 'C0496',
    order_date: ISODate('2023-07-11T00:00:00.000Z'),
    order_total: 344265.42
  }
]
```

**Explanation.** Filter → projection (four fields, `_id` suppressed) → descending sort → limit. The largest basket (O01079, 457,112.65) is plausible: 95.5 % of it is Electronics lines with quantity > 1. It was kept because the validity rules say outliers are investigated, not deleted.

### Q3 COUNT per status

**Output (real mongosh run):**

```text
[
  {
    _id: 'Delivered',
    orders: 2570
  },
  {
    _id: 'Cancelled',
    orders: 220
  },
  {
    _id: 'Returned',
    orders: 135
  }
]
```

**Explanation.** Counts per status. Only three statuses exist after normalisation (`delivered`, `DELIVERED`, `canceled` were merged). 2,570 + 220 + 135 = 2,925, which reconciles to the cleaned `orders` count (2,925).

### Q4 COMPARISON + ARRAY query: Electronics products priced above 30000 (sorted, projected)

**Output (real mongosh run):**

```text
[
  {
    product_id: 'P033',
    name: 'Electronics Item 13',
    unit_price: 57935.1
  },
  {
    product_id: 'P040',
    name: 'Electronics Item 20',
    unit_price: 57434.07
  },
  {
    product_id: 'P021',
    name: 'Electronics Item 1',
    unit_price: 57377.64
  },
  {
    product_id: 'P037',
    name: 'Electronics Item 17',
    unit_price: 56803.12
  },
  {
    product_id: 'P038',
    name: 'Electronics Item 18',
    unit_price: 51793.63
  },
  {
    product_id: 'P032',
    name: 'Electronics Item 12',
    unit_price: 49411.7
  },
  {
    product_id: 'P027',
    name: 'Electronics Item 7',
    unit_price: 48516.81
  },
  {
    product_id: 'P026',
    name: 'Electronics Item 6',
    unit_price: 41219.28
  },
  {
    product_id: 'P035',
    name: 'Electronics Item 15',
    unit_price: 37431.73
  },
  {
    product_id: 'P034',
    name: 'Electronics Item 14',
    unit_price: 36563.25
  },
  {
    product_id: 'P029',
    name: 'Electronics Item 9',
    unit_price: 33332.15
  }
]
```

**Explanation.** Comparison operator, projection and sort on `products`. All Electronics spelling variants now match `'Electronics'`, so none are missed by the filter.

### Q5 EMBEDDED ARRAY: orders containing a line with qty >= 4 (count) and one sample

**Output (real mongosh run):**

```text
1259
{
  order_id: 'O00211',
  lines: [
    {
      product_id: 'P089',
      qty: 4,
      unit_price: 1431.04,
      line_total: 5724.16
    },
    {
      product_id: 'P033',
      qty: 4,
      unit_price: 57935.1,
      line_total: 231740.4
    }
  ]
}
```

**Explanation.** `$elemMatch` queries the embedded `lines` array so both conditions apply to the *same* line. 1,259 of 2,925 orders contain a line with quantity ≥ 4. The sample shows the embedded design: one document holds the whole basket.

### Q6 REFERENCE ($lookup orders -> customers): top 5 customers by Delivered revenue

**Output (real mongosh run):**

```text
[
  {
    orders: 9,
    customer_id: 'C0496',
    name: 'Saanvi Gupta',
    city: 'Mumbai',
    tier: 'Silver',
    revenue: 1008421.8
  },
  {
    orders: 7,
    customer_id: 'C0473',
    name: 'Arjun Joshi',
    city: 'Jaipur',
    tier: 'Gold',
    revenue: 810859.94
  },
  {
    orders: 10,
    customer_id: 'C0439',
    name: 'Riya Singh',
    city: 'Jaipur',
    tier: 'Silver',
    revenue: 756306.05
  },
  {
    orders: 7,
    customer_id: 'C0493',
    name: 'Aditya Singh',
    city: 'Hyderabad',
    tier: 'Bronze',
    revenue: 751128.52
  },
  {
    orders: 9,
    customer_id: 'C0002',
    name: 'Aarav Mehta',
    city: 'Chennai',
    tier: 'Bronze',
    revenue: 740474.56
  }
]
```

**Explanation.** **Relationship-aware (reference):** `orders` stores only `customer_id`; `$lookup` joins it to `customers` to attach name, city and tier. Stage order matters: `$group` and `$limit` run *before* `$lookup`, so only 5 joins are performed instead of about 500.

### Q7 EMBEDDED + REFERENCE ($unwind lines, $lookup products): revenue by product category (Delivered)

**Output (real mongosh run):**

```text
[
  {
    units: 2553,
    category: 'Electronics',
    revenue: 84805848.86
  },
  {
    units: 2392,
    category: 'Home',
    revenue: 13435583.45
  },
  {
    units: 2397,
    category: 'Clothing',
    revenue: 5756087.98
  },
  {
    units: 2395,
    category: 'Toys',
    revenue: 4956489.25
  },
  {
    units: 2254,
    category: 'Beauty',
    revenue: 3747749.01
  },
  {
    units: 2319,
    category: 'Grocery',
    revenue: 383754.48
  }
]
```

**Explanation.** **Relationship-aware (embedded + reference):** `$unwind` explodes the embedded `lines` array (one row per line), then `$lookup` fetches `category` from `products` by `lines.product_id`. Electronics earns 84.8M of 113.1M total (75 %) because its unit prices are 10–100× the others, even though units sold are similar across categories (2,254–2,553).

### Q8 REFERENCE ($lookup orders -> stores): orders and revenue by region

**Output (real mongosh run):**

```text
[
  {
    orders: 980,
    region: 'South',
    revenue: 42996588.23
  },
  {
    orders: 633,
    region: 'North',
    revenue: 29308049.27
  },
  {
    orders: 622,
    region: 'West',
    revenue: 26857585.29
  },
  {
    orders: 335,
    region: 'East',
    revenue: 13923290.24
  }
]
```

**Explanation.** **Reference join** orders → stores to roll revenue up to region. South has the most orders (980); its stores are Bengaluru, Chennai, Hyderabad.

### Q9 Monthly Delivered revenue, 2024 (date operators)

**Output (real mongosh run):**

```text
[
  {
    orders: 117,
    month: 1,
    revenue: 4411729.79
  },
  {
    orders: 92,
    month: 2,
    revenue: 2764279.84
  },
  {
    orders: 93,
    month: 3,
    revenue: 4737043.37
  },
  {
    orders: 124,
    month: 4,
    revenue: 4733002.59
  },
  {
    orders: 105,
    month: 5,
    revenue: 3870849.09
  },
  {
    orders: 134,
    month: 6,
    revenue: 6994967.65
  },
  {
    orders: 113,
    month: 7,
    revenue: 5336449.51
  },
  {
    orders: 116,
    month: 8,
    revenue: 4701265.73
  },
  {
    orders: 94,
    month: 9,
    revenue: 3795077.21
  },
  {
    orders: 107,
    month: 10,
    revenue: 5604286.5
  },
  {
    orders: 108,
    month: 11,
    revenue: 5155374.61
  },
  {
    orders: 97,
    month: 12,
    revenue: 3981792.78
  }
]
```

**Explanation.** Date operator `$month` inside `$group`. Gives the 2024 monthly series; months 6 and 10 are the highest. The data are random, so this is not a real seasonal effect.

### Q10 Customers with NO orders (anti-join with $lookup)

**Output (real mongosh run):**

```text
customers without any order: 1  (of 500 customers)
```

**Explanation.** Anti-join pattern: `$lookup` then keep customers whose joined array is empty. 1 customer (C0224) has no order: that customer had no orders in the raw data either, i.e. it is not caused by cleaning (average is 5.85 orders per customer, so a few zero-order customers are expected by chance).

### Q11 Quarantined orders by reason (audit of what cleaning set aside)

**Output (real mongosh run):**

```text
[
  {
    _id: 'unknown_customer',
    n: 19
  },
  {
    _id: 'unknown_product',
    n: 17
  },
  {
    _id: 'non_positive_qty',
    n: 15
  },
  {
    _id: 'future_order_date',
    n: 14
  },
  {
    _id: 'unknown_store',
    n: 12
  }
]
```

**Explanation.** Audit query on `orders_quarantine`: why 75 orders were set aside. The reason counts add to 77 because 2 order(s) had more than one problem.

### Q12 Validator test: inserting an invalid order must be rejected

**Output (real mongosh run):**

```text
Rejected as expected: code 121 - Document failed validation
```

**Explanation.** Server-side schema validation (`$jsonSchema`) rejects an order whose `status` is not an allowed value (error code 121, *Document failed validation*), proving the cleaned model is protected going forward.


![Revenue charts](images/chart_revenue.png)

---

## 7. How to reproduce

```bash
cd assignment1/scripts
python3 generate_data.py                    # optional: regenerates data/raw/*.json (seed 075086 -> same data)
mongosh --quiet --file 01_load_raw.js       # loads raw collections
mongosh --quiet --file 02_validate_before.js
mongosh --quiet --file 03_clean.js
mongosh --quiet --file 04_validate_after.js
mongosh --quiet --file 05_queries.js
```

Requirements: MongoDB 5.0+ and mongosh (scripts were run on MongoDB 7.0.50). Run the commands from inside `scripts/` because file paths are relative. Cleaned data is also provided as JSON in `data/clean/` (import with `mongoimport --db retail_a1 --collection orders --jsonArray --file data/clean/orders.json`).

## 8. Repository layout

```text
assignment1/
├── README.md                  <- this document
├── IMAGES.md                  <- all output screenshots + charts
├── data/raw/*.json            <- synthetic data WITH injected faults
├── data/clean/*.json          <- cleaned data + orders_quarantine.json
├── data/injection_manifest.json
├── scripts/                   <- generator + mongosh scripts (01..05, checks.js)
├── outputs/*.json             <- real output of every script run (JSON)
└── images/*.png               <- rendered outputs and charts
```
