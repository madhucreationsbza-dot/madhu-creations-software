// Sample Retail Products Dataset for Bulk Upload Template (5-field schema)

export interface ExcelProductRow {
  SKU: string;
  Name: string;
  Category: string;
  "HSN Code": string;
  Discountable: "Yes" | "No";
}

export const SAMPLE_100_PRODUCTS: ExcelProductRow[] = [
  { SKU: "GROC-RIC-001", Name: "India Gate Basmati Rice Feast Rozzana 5kg", Category: "Grocery & Staples", "HSN Code": "1006", Discountable: "Yes" },
  { SKU: "GROC-ATT-002", Name: "Aashirvaad Superior MP Sharbati Atta 10kg", Category: "Grocery & Staples", "HSN Code": "1101", Discountable: "Yes" },
  { SKU: "GROC-DAL-003", Name: "Tata Sampann Unpolished Toor Dal 1kg", Category: "Grocery & Staples", "HSN Code": "0713", Discountable: "Yes" },
  { SKU: "GROC-DAL-004", Name: "Tata Sampann Organic Moong Dal Yellow Split 1kg", Category: "Grocery & Staples", "HSN Code": "0713", Discountable: "Yes" },
  { SKU: "OIL-SUN-005", Name: "Fortune Sunlite Refined Sunflower Oil 1L Pouch", Category: "Edible Oils", "HSN Code": "1512", Discountable: "No" },
  { SKU: "OIL-MUS-006", Name: "Fortune Kachi Ghani Pure Mustard Oil 1L Bottle", Category: "Edible Oils", "HSN Code": "1514", Discountable: "No" },
  { SKU: "GROC-SLT-007", Name: "Tata Salt Vacuum Evaporated Iodized Salt 1kg", Category: "Grocery & Staples", "HSN Code": "2501", Discountable: "No" },
  { SKU: "GROC-SGR-008", Name: "Madhur Pure & Hygienic Sulphur Free Sugar 5kg", Category: "Grocery & Staples", "HSN Code": "1701", Discountable: "No" },
  { SKU: "SPC-TUR-009", Name: "Everest Turmeric Powder 500g", Category: "Spices & Masalas", "HSN Code": "0910", Discountable: "Yes" },
  { SKU: "SPC-CHL-010", Name: "Everest Tikhalal Red Chilli Powder 500g", Category: "Spices & Masalas", "HSN Code": "0904", Discountable: "Yes" },
  { SKU: "SPC-GAR-011", Name: "Everest Garam Masala Powder 200g Box", Category: "Spices & Masalas", "HSN Code": "0910", Discountable: "Yes" },
  { SKU: "SPC-PEP-012", Name: "Catch Black Pepper Powder Sprinkler 100g", Category: "Spices & Masalas", "HSN Code": "0904", Discountable: "Yes" },
  { SKU: "GROC-DAL-013", Name: "Tata Sampann Chana Dal 1kg", Category: "Grocery & Staples", "HSN Code": "0713", Discountable: "Yes" },
  { SKU: "GROC-RIC-014", Name: "Daawat Rozana Gold Basmati Rice 5kg", Category: "Grocery & Staples", "HSN Code": "1006", Discountable: "Yes" },
  { SKU: "OIL-SAF-015", Name: "Saffola Gold Pro Healthy Heart Edible Oil 5L Jar", Category: "Edible Oils", "HSN Code": "1515", Discountable: "Yes" },
  { SKU: "BEV-TEA-016", Name: "Tata Tea Gold Royal Leaf Black Tea 1kg", Category: "Beverages", "HSN Code": "0902", Discountable: "Yes" },
  { SKU: "BEV-TEA-017", Name: "Brooke Bond Red Label Natural Care Tea 1kg", Category: "Beverages", "HSN Code": "0902", Discountable: "Yes" },
  { SKU: "BEV-COF-018", Name: "Bru Instant Coffee Jar 200g", Category: "Beverages", "HSN Code": "2101", Discountable: "Yes" },
  { SKU: "BEV-COF-019", Name: "Nescafe Classic 100% Pure Coffee Glass Jar 200g", Category: "Beverages", "HSN Code": "2101", Discountable: "No" },
  { SKU: "BEV-HLT-020", Name: "Bournvita Chocolate Health Drink Refill 1kg", Category: "Beverages", "HSN Code": "1901", Discountable: "Yes" },
  { SKU: "BEV-HLT-021", Name: "Horlicks Classic Malt Health Drink Jar 1kg", Category: "Beverages", "HSN Code": "1901", Discountable: "Yes" },
  { SKU: "BEV-JUC-022", Name: "Real Fruit Power Mango Juice 1L Tetra Pak", Category: "Beverages", "HSN Code": "2009", Discountable: "Yes" },
  { SKU: "BEV-JUC-023", Name: "Tropicana 100% Orange Delight Juice 1L", Category: "Beverages", "HSN Code": "2009", Discountable: "Yes" },
  { SKU: "BEV-SOD-024", Name: "Coca-Cola Original Taste 2L PET Bottle", Category: "Beverages", "HSN Code": "2202", Discountable: "No" },
  { SKU: "BEV-SOD-025", Name: "Thums Up Toofani Carbonated Drink 750ml", Category: "Beverages", "HSN Code": "2202", Discountable: "No" },
  { SKU: "BEV-WAT-026", Name: "Kinley Mineral Water 1L Bottle Pack of 12", Category: "Beverages", "HSN Code": "2201", Discountable: "No" },
  { SKU: "BEV-TEA-027", Name: "Wagh Bakri Premium Leaf Tea Pouch 500g", Category: "Beverages", "HSN Code": "0902", Discountable: "Yes" },
  { SKU: "BEV-ENG-028", Name: "Red Bull Energy Drink Can 250ml", Category: "Beverages", "HSN Code": "2202", Discountable: "No" },
  { SKU: "BEV-JUC-029", Name: "Frooti Mango Drink 1.2L Bottle", Category: "Beverages", "HSN Code": "2202", Discountable: "Yes" },
  { SKU: "BEV-TEA-030", Name: "Twinings Green Tea Pure Lemon & Honey 25 Bags", Category: "Beverages", "HSN Code": "0902", Discountable: "Yes" },
  { SKU: "DRY-BUT-031", Name: "Amul Pasteurised Butter 500g Carton", Category: "Dairy & Breakfast", "HSN Code": "0405", Discountable: "No" },
  { SKU: "DRY-GHE-032", Name: "Amul Pure Ghee 1L Tin", Category: "Dairy & Breakfast", "HSN Code": "0405", Discountable: "No" },
  { SKU: "DRY-CHS-033", Name: "Amul Processed Cheese Block 200g", Category: "Dairy & Breakfast", "HSN Code": "0406", Discountable: "No" },
  { SKU: "DRY-CER-034", Name: "Kellogg's Corn Flakes Original 1.2kg Family Pack", Category: "Dairy & Breakfast", "HSN Code": "1904", Discountable: "Yes" },
  { SKU: "DRY-CER-035", Name: "Quaker Rolled Oats 1kg Pouch", Category: "Dairy & Breakfast", "HSN Code": "1104", Discountable: "Yes" },
  { SKU: "DRY-NUT-036", Name: "Nutella Hazelnut Cocoa Spread 350g Jar", Category: "Dairy & Breakfast", "HSN Code": "1806", Discountable: "Yes" },
  { SKU: "DRY-JAM-037", Name: "Kissan Mixed Fruit Jam 500g Glass Jar", Category: "Dairy & Breakfast", "HSN Code": "2007", Discountable: "Yes" },
  { SKU: "DRY-MLK-038", Name: "Nestle Everyday Dairy Whitener Milk Powder 1kg", Category: "Dairy & Breakfast", "HSN Code": "0402", Discountable: "Yes" },
  { SKU: "DRY-PNT-039", Name: "Pintola All Natural Peanut Butter Crunchy 1kg", Category: "Dairy & Breakfast", "HSN Code": "2008", Discountable: "Yes" },
  { SKU: "DRY-HNY-040", Name: "Dabur 100% Pure Squeezy Honey 500g", Category: "Dairy & Breakfast", "HSN Code": "0409", Discountable: "Yes" },
  { SKU: "DRY-MIX-041", Name: "MTR Instant Rava Idli Mix 500g", Category: "Dairy & Breakfast", "HSN Code": "2106", Discountable: "Yes" },
  { SKU: "DRY-CHH-042", Name: "Amul Masti Spiced Buttermilk 200ml Pack of 6", Category: "Dairy & Breakfast", "HSN Code": "0403", Discountable: "No" },
  { SKU: "DRY-CER-043", Name: "Kellogg's Chocos Moons & Stars 375g Box", Category: "Dairy & Breakfast", "HSN Code": "1904", Discountable: "Yes" },
  { SKU: "DRY-CRM-044", Name: "Amul Fresh Cream 250ml Tetra Pak", Category: "Dairy & Breakfast", "HSN Code": "0401", Discountable: "No" },
  { SKU: "DRY-OAT-045", Name: "Saffola Masala Oats Classic Masala 500g", Category: "Dairy & Breakfast", "HSN Code": "1904", Discountable: "Yes" },
  { SKU: "SNK-BIS-046", Name: "Parle-G Gold Glucose Biscuits 1kg Family Pack", Category: "Snacks & Confectionery", "HSN Code": "1905", Discountable: "Yes" },
  { SKU: "SNK-BIS-047", Name: "Britannia Good Day Butter Cookies 600g Pack", Category: "Snacks & Confectionery", "HSN Code": "1905", Discountable: "Yes" },
  { SKU: "SNK-BIS-048", Name: "Oreo Original Vanilla Creme Biscuits 300g", Category: "Snacks & Confectionery", "HSN Code": "1905", Discountable: "Yes" },
  { SKU: "SNK-CHP-049", Name: "Lay's Classic Salted Potato Chips 115g", Category: "Snacks & Confectionery", "HSN Code": "2005", Discountable: "No" },
  { SKU: "SNK-NAM-050", Name: "Kurkure Masala Munch Crispy Snack 135g", Category: "Snacks & Confectionery", "HSN Code": "2106", Discountable: "No" },
  { SKU: "SNK-NAM-051", Name: "Haldiram's Nagpur Aloo Bhujia 1kg Mega Pack", Category: "Snacks & Confectionery", "HSN Code": "2106", Discountable: "Yes" },
  { SKU: "SNK-CHO-052", Name: "Cadbury Dairy Milk Silk Chocolate Bar 150g", Category: "Snacks & Confectionery", "HSN Code": "1806", Discountable: "Yes" },
  { SKU: "SNK-NOD-053", Name: "Maggi 2-Minute Masala Instant Noodles 12-Pack", Category: "Snacks & Confectionery", "HSN Code": "1902", Discountable: "No" },
  { SKU: "SNK-BIS-054", Name: "Britannia Marie Gold Biscuits 1kg Combo Pack", Category: "Snacks & Confectionery", "HSN Code": "1905", Discountable: "Yes" },
  { SKU: "SNK-CHP-055", Name: "Doritos Cheese Supreme Nacho Crisps 140g", Category: "Snacks & Confectionery", "HSN Code": "1905", Discountable: "Yes" },
  { SKU: "SNK-CHO-056", Name: "Nestle KitKat 4-Finger Milk Chocolate Pack of 8", Category: "Snacks & Confectionery", "HSN Code": "1806", Discountable: "Yes" },
  { SKU: "SNK-NAM-057", Name: "Bikaji Bikaneri Bhujia 1kg Pouch", Category: "Snacks & Confectionery", "HSN Code": "2106", Discountable: "Yes" },
  { SKU: "SNK-BIS-058", Name: "Sunfeast Dark Fantasy Choco Fills 300g", Category: "Snacks & Confectionery", "HSN Code": "1905", Discountable: "Yes" },
  { SKU: "SNK-POP-059", Name: "ACT II Golden Sizzle Microwave Popcorn Pack of 3", Category: "Snacks & Confectionery", "HSN Code": "1005", Discountable: "Yes" },
  { SKU: "SNK-PST-060", Name: "Sunfeast Yippee Magic Masala Noodles 12-Pack", Category: "Snacks & Confectionery", "HSN Code": "1902", Discountable: "Yes" },
  { SKU: "PRC-SOP-061", Name: "Dove Cream Beauty Bathing Bar 125g Pack of 4", Category: "Personal Care", "HSN Code": "3401", Discountable: "Yes" },
  { SKU: "PRC-SOP-062", Name: "Dettol Original Germ Protection Soap Pack of 4", Category: "Personal Care", "HSN Code": "3401", Discountable: "Yes" },
  { SKU: "PRC-SHM-063", Name: "Head & Shoulders Cool Menthol Shampoo 650ml", Category: "Personal Care", "HSN Code": "3305", Discountable: "Yes" },
  { SKU: "PRC-TPS-064", Name: "Colgate Strong Teeth Toothpaste 500g Saver Pack", Category: "Personal Care", "HSN Code": "3306", Discountable: "Yes" },
  { SKU: "PRC-TBR-065", Name: "Oral-B CrissCross Soft Toothbrush Pack of 4", Category: "Personal Care", "HSN Code": "9603", Discountable: "Yes" },
  { SKU: "PRC-LOT-066", Name: "Nivea Nourishing Body Milk Lotion 400ml", Category: "Personal Care", "HSN Code": "3304", Discountable: "Yes" },
  { SKU: "PRC-OIL-067", Name: "Parachute 100% Pure Coconut Hair Oil 600ml", Category: "Personal Care", "HSN Code": "1513", Discountable: "No" },
  { SKU: "PRC-FWS-068", Name: "Himalaya Purifying Neem Face Wash 200ml", Category: "Personal Care", "HSN Code": "3304", Discountable: "Yes" },
  { SKU: "PRC-DEO-069", Name: "Nivea Men Fresh Active Deodorant Spray 150ml", Category: "Personal Care", "HSN Code": "3307", Discountable: "Yes" },
  { SKU: "PRC-HWS-070", Name: "Lifebuoy Total 10 Handwash Refill Pouch 750ml", Category: "Personal Care", "HSN Code": "3401", Discountable: "Yes" },
  { SKU: "HOM-DET-071", Name: "Surf Excel Matic Front Load Liquid Detergent 2L", Category: "Home & Cleaning", "HSN Code": "3402", Discountable: "Yes" },
  { SKU: "HOM-DET-072", Name: "Ariel Complete Detergent Washing Powder 4kg", Category: "Home & Cleaning", "HSN Code": "3402", Discountable: "Yes" },
  { SKU: "HOM-DSH-073", Name: "Vim Dishwash Gel Lemon 750ml Bottle", Category: "Home & Cleaning", "HSN Code": "3402", Discountable: "Yes" },
  { SKU: "HOM-FLR-074", Name: "Lizol Disinfectant Surface Cleaner Citrus 2L", Category: "Home & Cleaning", "HSN Code": "3808", Discountable: "Yes" },
  { SKU: "HOM-TOI-075", Name: "Harpic Power Plus Toilet Cleaner 1L Pack of 2", Category: "Home & Cleaning", "HSN Code": "3808", Discountable: "Yes" },
  { SKU: "HOM-FAB-076", Name: "Comfort After Wash Morning Fresh Fabric Conditioner 860ml", Category: "Home & Cleaning", "HSN Code": "3809", Discountable: "Yes" },
  { SKU: "HOM-MOS-077", Name: "Good Knight Gold Flash Liquid Vaporiser Refill 45ml", Category: "Home & Cleaning", "HSN Code": "3808", Discountable: "No" },
  { SKU: "HOM-GLS-078", Name: "Colin Glass & Surface Cleaner Spray 500ml", Category: "Home & Cleaning", "HSN Code": "3402", Discountable: "Yes" },
  { SKU: "HOM-TIS-079", Name: "Origami So Soft Facial Tissue Box 200 Pulls", Category: "Home & Cleaning", "HSN Code": "4818", Discountable: "Yes" },
  { SKU: "HOM-FOI-080", Name: "Freshwrapp Aluminium Foil 72 Meters Roll", Category: "Home & Cleaning", "HSN Code": "7607", Discountable: "No" },
  { SKU: "APP-TSH-081", Name: "Men's 100% Combed Cotton Polo T-Shirt Navy", Category: "Apparel & Fashion", "HSN Code": "6105", Discountable: "Yes" },
  { SKU: "APP-SHT-082", Name: "Raymond Formal Cotton Slim Fit White Shirt", Category: "Apparel & Fashion", "HSN Code": "6205", Discountable: "Yes" },
  { SKU: "APP-JNS-083", Name: "Levi's 511 Slim Fit Stretch Denim Jeans Indigo", Category: "Apparel & Fashion", "HSN Code": "6203", Discountable: "Yes" },
  { SKU: "APP-KRT-084", Name: "Women's Printed Straight Cotton Kurti Teal", Category: "Apparel & Fashion", "HSN Code": "6204", Discountable: "Yes" },
  { SKU: "APP-SAR-085", Name: "Madhu Creations Pure Silk Zari Border Saree", Category: "Apparel & Fashion", "HSN Code": "5007", Discountable: "Yes" },
  { SKU: "APP-SCK-086", Name: "Jockey Men's Cotton Ankle Socks Pack of 3", Category: "Apparel & Fashion", "HSN Code": "6115", Discountable: "No" },
  { SKU: "APP-DUP-087", Name: "Chanderi Embroidered Festive Dupatta", Category: "Apparel & Fashion", "HSN Code": "6214", Discountable: "Yes" },
  { SKU: "APP-LGG-088", Name: "Women's Stretchable Ankle Length Leggings Black", Category: "Apparel & Fashion", "HSN Code": "6104", Discountable: "Yes" },
  { SKU: "APP-KID-089", Name: "Kids Pure Cotton Printed Co-ord Set", Category: "Apparel & Fashion", "HSN Code": "6111", Discountable: "Yes" },
  { SKU: "APP-TWL-090", Name: "Bombay Dyeing Soft Bath Towel 70x140cm", Category: "Apparel & Fashion", "HSN Code": "6302", Discountable: "Yes" },
  { SKU: "ELC-LED-091", Name: "Philips 9W B22 Cool Daylight LED Bulb Pack of 4", Category: "Electronics & Accessories", "HSN Code": "8539", Discountable: "Yes" },
  { SKU: "ELC-BAT-092", Name: "Duracell Ultra Alkaline AA Batteries Pack of 8", Category: "Electronics & Accessories", "HSN Code": "8506", Discountable: "No" },
  { SKU: "ELC-EXT-093", Name: "Anchor 4-Socket Extension Board with Surge Protector", Category: "Electronics & Accessories", "HSN Code": "8537", Discountable: "Yes" },
  { SKU: "ELC-CBL-094", Name: "boAt Braided Type-C Fast Charging Cable 1.5m", Category: "Electronics & Accessories", "HSN Code": "8544", Discountable: "Yes" },
  { SKU: "ELC-EAR-095", Name: "boAt Bassheads 100 Wired In-Ear Earphones", Category: "Electronics & Accessories", "HSN Code": "8518", Discountable: "Yes" },
  { SKU: "ELC-CHG-096", Name: "Samsung 25W PD Type-C Travel Adapter", Category: "Electronics & Accessories", "HSN Code": "8504", Discountable: "No" },
  { SKU: "ELC-USB-097", Name: "SanDisk Ultra Dual Drive 64GB USB 3.0 Pendrive", Category: "Electronics & Accessories", "HSN Code": "8523", Discountable: "No" },
  { SKU: "ELC-MSE-098", Name: "Logitech M221 Wireless Silent Optical Mouse", Category: "Electronics & Accessories", "HSN Code": "8471", Discountable: "Yes" },
  { SKU: "STN-NTB-099", Name: "Classmate Pulse 6-Subject Spiral Notebook 300 Pages", Category: "Stationery & Office", "HSN Code": "4820", Discountable: "Yes" },
  { SKU: "STN-PEN-100", Name: "Reynolds 045 Fine Ball Pen Blue Pack of 20", Category: "Stationery & Office", "HSN Code": "9608", Discountable: "No" },
];

// Trigger browser download of the Sample Products Excel File with only the 5 required columns
export async function download100SampleProductsExcel() {
  const XLSX = await import("xlsx");
  const rows = SAMPLE_100_PRODUCTS.map((row) => ({
    SKU: row.SKU,
    Name: row.Name,
    Category: row.Category,
    "HSN Code": row["HSN Code"],
    Discountable: row.Discountable,
  }));
  const worksheet = XLSX.utils.json_to_sheet(rows);

  worksheet["!cols"] = [
    { wch: 16 }, // SKU
    { wch: 44 }, // Name
    { wch: 24 }, // Category
    { wch: 14 }, // HSN Code
    { wch: 14 }, // Discountable
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Products Template");
  XLSX.writeFile(workbook, "sample_products_template.xlsx");
}
