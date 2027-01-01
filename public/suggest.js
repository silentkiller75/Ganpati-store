// What goes with what, for "You may also like". It all runs on the customer's own phone: no request and no AI service.
// Each line: a kind of product, the words in a name that tell it, and what people like to buy with it, best first.
// The first line that fits wins, so packaged things stand above the plain food they are named after: "tomato ketchup"
// is a sauce and "coconut oil" is for hair. To teach the store something new, add a word or a line here.
const KINDS = Object.fromEntries(`
popcorn: popcorn | cola juice chips chocolate
handwash: hand ?wash, sanitizer | soap facewash tissue floor
facewash: face ?wash, face cream, fairness, scrub, sunscreen | soap lotion shampoo
toothpaste: toothpaste, colgate, pepsodent, sensodyne, close ?up, dant | brush soap facewash shampoo
brush: tooth ?brush | toothpaste soap
hairoil: hair oil, coconut oil, amla hair, parachute, almond oil, navratna | shampoo soap lotion
shampoo: shampoo, conditioner, clinic plus, sunsilk, head (and|&) shoulders | hairoil soap facewash lotion
lotion: lotion, moisturi[sz]er, vaseline, nivea, cold cream, boro ?plus, boroline, lip balm, talc | soap facewash deo
deo: deo, deodorant, perfume, body spray, fogg, axe | soap razor lotion
razor: razor, gillette, shaving, blade | deo facewash soap
pads: pad, pads, whisper, stayfree, sofy | tissue chocolate handwash
dishwash: dish ?wash, vim, pril, scrubber, scotch.?brite | detergent floor handwash
detergent: detergent, surf, ariel, tide, rin, ghadi, wheel, washing powder, comfort, fabric | dishwash floor soap
floor: floor cleaner, toilet cleaner, lizol, harpic, phenyl, domex, colin, broom, mop, cleaner | dishwash detergent handwash freshener
freshener: odonil, freshener, good ?knight, all ?out, mosquito, hit | floor detergent
tissue: tissue, napkin, foil | handwash floor
soap: soap, lux, dettol, lifebuoy, dove, santoor, cinthol, pears, hamam | shampoo facewash handwash hairoil lotion
agarbatti: agarbatti, incense, dhoop, sambrani | camphor diya matchbox wicks coconut ghee sweet banana fruit
camphor: camphor, kapoor, kapur | agarbatti diya wicks matchbox coconut ghee sweet
diya: diya, diyas, deepak | wicks ghee matchbox agarbatti camphor sweet coconut
wicks: wick, wicks, batti, bati, cotton | diya ghee camphor matchbox agarbatti coconut
pooja: pooja, puja, kumkum, roli, sindoor, moli, kalawa, chandan, gangajal, haldi kumkum, hawan | agarbatti diya camphor coconut wicks ghee sweet banana fruit
matchbox: match ?box, matches, lighter | agarbatti diya camphor
pen: pen, pens, pencil, notebook, copy, register, eraser, marker, stapler, a4 | pen chocolate biscuit noodles
chocolate: chocolate, cadbury, dairy milk, silk, kit ?kat, 5 ?star, munch choco, perk, gems, snickers, ferrero, galaxy, milky ?bar, toffee, candy, eclairs | chips cola biscuit chocolate icecream
icecream: ice ?cream, kulfi, cornetto | chocolate biscuit
sweet: soan papdi, gulab jamun, rasgulla, rasogolla, ladoo, laddu, barfi, halwa, sweet, mithai | namkeen cola agarbatti
cake: cake, muffin, pastry, swiss roll | cola milk coffee chocolate
rusk: rusk, toast(ea)?, khari | tea milk butter coffee
biscuit: biscuits?, cookies?, parle.?g, marie, oreo, good day, bourbon, hide (and|&) seek, dark fantasy, monaco, krack ?jack, tiger, jim jam, 50.?50, milk bikis, nice time, cream biscuit | tea milk coffee namkeen
noodles: noodles?, maggi, yippee, pasta, macaroni, chowmein, ramen, cup.?noodles, hakka | sauce egg cheese cola chilli onion
soup: soup | bread noodles butter
breakfast: upma, poha, vermicelli, seviyan, sewai, idli, dosa, dalia, daliya, suji, sooji, rava | onion namkeen milk tea sauce peanut
cereal: corn ?flakes, chocos, cereals?, muesli, granola, oats, flakes, kellogg.?s? | milk honey banana fruit sugar
chips: chips, wafers?, lay.?s, kurkure, bingo, mad angles, uncle chips?, doritos, pringles, balaji, nachos, cheetos, crax, tedhe medhe | cola chocolate namkeen juice biscuit
jam: jam, spread, nutella, peanut butter, marmalade | bread butter milk biscuit
namkeen: bhujia, namkeen, mixture, sev, haldiram.?s?, bikaji, peanuts?, chana jor, chivda, mathri | tea cola chips onion lemon
cola: coca.?cola, coke, pepsi, thums.?up, sprite, 7.?up, limca, fanta, mountain dew, dew, soda, sting, red bull, energy drink, cola, cold drink, campa | chips namkeen chocolate popcorn biscuit
juice: juice, frooti, maaza, slice, real, tropicana, appy, paper ?boat, lassi, chaas, butter ?milk, milk ?shake, rasna, tang, glucon.?d, glucose, badam | biscuit chips cake namkeen
water: water, bisleri, kinley, aquafina | chips biscuit cola
pickle: pickle, achaa?r | flour curd dal papad
papad: papa?d, appalam | dal rice pickle
honey: honey, shahad | bread cereal lemon tea milk
sauce: ketchup, sauce, mayo, mayonnaise, chutney, schezwan, vinegar | noodles bread chips egg
healthdrink: bournvita, horlicks, boost, complan, protinex, health drink | milk biscuit sugar cereal
coffee: coffee, nescafe, bru | milk sugar biscuit rusk
tea: tea, chai, taj mahal, red label, wagh bakri, green tea | milk sugar biscuit rusk namkeen
cheese: cheese, slices | bread noodles butter sauce
butter: butter, margarine | bread jam egg flour
paneer: paneer, tofu | masala onion tomato curd cream
curd: curd, dahi, yogh?urt, raita | rice flour pickle sugar namkeen
ghee: ghee | flour dal wicks sugar besan
cream: fresh cream, malai, condensed milk, milk ?maid | masala paneer sugar
bread: bread, pav, bun, buns, kulcha, pizza base | butter jam egg milk cheese sauce
milkpowder: milk powder, everyday, dairy whitener | tea coffee sugar
milk: milk, doodh, amul taaza, mother dairy | bread cereal tea sugar biscuit coffee healthdrink rusk
egg: eggs?, anda | bread butter onion noodles
masala: masala, turmeric, haldi, dhania, coriander, cumin, jeera, garam, everest, mdh, catch, pepper, hing, elaichi, spice | oil onion tomato dal salt
salt: salt, namak | flour dal oil masala
besan: besan, gram flour | oil onion chilli masala salt
flour: atta, flour, maida, aata | ghee oil salt sugar dal curd
rice: rice, chawal, basmati | dal ghee masala curd papad
dal: dal, daal, toor, moong, chana, masoor, urad, rajma, chole, lobia, lentils? | rice ghee masala onion tomato
chilli: chill?i, mirch, green chilli | masala onion lemon
oil: oil, mustard oil, refined, sunflower, fortune | flour masala besan onion salt
sugar: sugar, chini, khand, jaggery, gur, mishri, bura | tea milk coffee lemon flour
peanut: peanut | tea onion lemon
coconut: coconut, nariyal | agarbatti camphor diya wicks ghee sugar sweet banana fruit
onion: onions?, pyaz | tomato potato chilli oil egg
tomato: tomato(es)?, tamatar | onion potato chilli masala
potato: potato(es)?, aloo | onion tomato oil masala
lemon: lemons?, nimbu | onion chilli sugar honey
banana: bananas?, kela | milk cereal bread honey
fruit: apples?, orange, mango, grapes, papaya, guava, pomegranate, fruits? | milk curd cereal honey juice
`.trim().split("\n").map((line) => {
  const [, kind, words, goes] = /^(\w+): (.+) \| (.+)$/.exec(line);
  return [kind, { test: new RegExp(`(^|[^a-z])(${words.split(", ").join("|")})(?![a-z])`), goes: goes.split(" ") }];
}));
// What one customer buys again and again. habits: [id, on how many days, first day, last day, how many each time], from
// the server. What was bought often and lately counts most. After three times the usual gap is known too: something
// bought every 3 days comes first when 3 days have passed (due), and waits a little when it was bought yesterday.
// Something that stopped long ago isn't due any more.
const habitsOf = (habits, today) => (habits || []).map(([id, times, first, last, qty]) => {
  const since = today - last, every = times > 2 ? (last - first) / (times - 1) : 0;
  const due = every > 0 && since >= Math.max(1, Math.floor(every * 0.85)) && since <= Math.max(5, every * 3);
  return { id, qty: Math.max(1, qty), due, every, score: times * 0.5 ** (since / 30) * (due ? 1.6 : every && since < every / 2 ? 0.5 : 1) };
}).sort((a, b) => b.score - a.score);
const suggester = (products) => {
  const plain = (p) => p.name.toLowerCase().replace(/['’]/g, ""), kinds = new Map(), common = {};
  for (const p of products) {
    const kind = Object.keys(KINDS).find((k) => KINDS[k].test.test(plain(p))) || "";
    kinds.set(p.id, kind);
    if (kind) { const c = common[p.cat] ||= {}; c[kind] = (c[kind] || 0) + 1; }
  }
  // A name that says nothing ("Special 200 g") counts as what its category mostly holds.
  const kindOf = (p) => kinds.get(p.id) || Object.entries(common[p.cat] || {}).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
  // from: [product, how much it counts], such as what is in the cart. together: what customers really bought in one
  // order, from the server. usual and best: ids, first ones first. tired: how much less a product counts because this
  // customer passed it by on earlier visits. Gives products that go with these, best first,
  // mixed so that the row isn't five kinds of bread.
  const goesWith = (from, { together = {}, usual = [], best = [], tired = () => 1, count = 12 } = {}) => {
    const has = new Set(from.map(([p]) => p.fam || p.id)), hasKinds = new Set(from.map(([p]) => kindOf(p))), score = new Map();
    const add = (p, n) => { if (p.stock !== "out" && !has.has(p.fam || p.id)) score.set(p, (score.get(p) || 0) + n); };
    const byId = new Map(products.map((p) => [p.id, p])), byKind = new Map();
    for (const p of products) { const k = kindOf(p); if (k) byKind.set(k, [...(byKind.get(k) || []), p]); }
    for (const [p, weight] of from) {
      (together[p.id] || []).forEach((id, i) => { if (byId.has(id)) add(byId.get(id), weight * (1.3 - i * 0.1)); });
      (KINDS[kindOf(p)]?.goes || []).forEach((k, i) => { if (!hasKinds.has(k)) for (const x of byKind.get(k) || []) add(x, weight * (1 - i * 0.1)); });
    }
    const one = new Map();
    for (const [p, n] of score) {
      const extra = (usual.includes(p.id) ? 0.3 : 0) + (best.includes(p.id) ? 0.2 : 0) + Math.min(0.2, (1 - p.price / p.mrp) * 0.5) + (p.image ? 0.1 : 0), sum = (n + extra) * tired(p), had = one.get(p.fam || p.id);
      if (!had || sum > had[1]) one.set(p.fam || p.id, [p, sum]);
    }
    const left = [...one.values()].sort((a, b) => b[1] - a[1]), out = [], seen = {};
    while (left.length && out.length < count) {
      let at = 0, most = -1;
      left.forEach(([p, n], i) => { const v = n * 0.45 ** (seen[kindOf(p)] || 0); if (v > most) { most = v; at = i; } });
      const [[p]] = left.splice(at, 1);
      seen[kindOf(p)] = (seen[kindOf(p)] || 0) + 1; out.push(p);
    }
    return out;
  };
  // How much each product is to this customer's taste, from 0 to 1. from: as above, what they bought, opened or chose.
  const tasteFor = (from) => {
    const kind = {}, cat = {}, add = (o, k, n) => { if (k) o[k] = (o[k] || 0) + n; };
    for (const [p, n] of from) { add(kind, kindOf(p), n); add(cat, p.cat, n); }
    const top = (o) => Math.max(1e-9, ...Object.values(o)), k = top(kind), c = top(cat);
    return (p) => 0.7 * ((kind[kindOf(p)] || 0) / k) + 0.3 * ((cat[p.cat] || 0) / c);
  };
  return { kindOf, goesWith, tasteFor };
};
if (typeof module !== "undefined") module.exports = { KINDS, habitsOf, suggester }; // for the tests
