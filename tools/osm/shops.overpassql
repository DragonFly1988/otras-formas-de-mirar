[out:json][timeout:60][bbox:-34.6170,-58.4270,-34.5770,-58.3900];
(
nwr["shop"~"^(supermarket|kiosk|convenience|bakery|pastry|grocery|general)$"];
nwr["amenity"~"^(pharmacy|toilets|drinking_water)$"];
way["leisure"="park"]["name"];
);
out tags center qt;
