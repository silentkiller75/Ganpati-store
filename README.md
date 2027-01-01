# Ganpati Mart

Online store for a mini mart: catalogue, customer accounts, orders sent to WhatsApp, and an admin panel.
It runs on Cloudflare's free plan, which includes the database.

## Put it online (once, about 10 minutes)

1. Make a free account at https://dash.cloudflare.com.
2. Go to **Workers & Pages > Create > Import a repository**, connect GitHub and pick this repo.
   Keep the name `ganpati-store`, even though the shop is called Ganpati Mart: another name would start a new, empty store. Leave the build command empty and the deploy command as `npx wrangler deploy`.
   The database is created by the first deploy, and the site fills it with the starting catalogue.
3. Open the new project's **Settings > Variables and Secrets** and add two values. Choose the type **Secret** for both, not Text:
   - `ADMIN_PASSWORD`: your admin password, 12 characters or more. Don't reuse one.
   - `APP_SECRET`: 32 or more random characters. Keep a copy somewhere safe and never change it:
     every customer's PIN stops working if it changes.
4. Your store is at `https://ganpati-store.<your-name>.workers.dev`. The admin panel is the same address with `#admin` at the end.
5. In admin, open **Shop details** and add your WhatsApp number, and your UPI ID if customers may pay their hisab by UPI. Then go through **Products** and correct the prices.

Later pushes to the branch you connected go live by themselves. They never overwrite your products or orders.

## Good to know

- **Customer login** is name, mobile number and a 6-digit PIN. The number is not checked by SMS, because SMS costs money.
  Instead, a new customer's first order asks you to **Open chat** with the number they typed. If the order is in that chat, tap
  **Number matches** (once per customer). Until then they can have only one order waiting.
- **Forgotten PIN**: the customer messages you from their own number, and you make a new PIN under **Customers**.
- **Stock**: leave empty if you don't count it. Online orders lower the count, counter sales don't.
- **Low stock** shows at the top of admin for counted products with 5 or fewer left.
- **Paid**: tick it on an order when you have the money. Until then the order counts in the customer's hisab, in the **Udhaar** tab, by itself. **Orders** opens on today; tap **Yesterday** or **All days** for older ones. Customers can't cancel orders or delete accounts; only you can cancel an order.
- **Changing orders**: customers can change an order for 10 minutes. Change the time or switch it off under **Orders**. It locks once you confirm money.
- **Closing the shop**: the button under **Orders** stops new orders and shows customers your message. To open and close by the clock, fill **Take orders from** and **Until** in **Shop details**.
- **Order alerts**: tap **Turn on order alerts** under **Orders** on each phone or computer that should get them. They arrive even when admin is closed.
  Alerts go through the browser maker's own service (Google, Apple, Microsoft or Mozilla) and carry no customer details. Changing the admin password ends them until you log in again on that device.
  On iPhone, first add admin to the Home Screen from Safari and open it from there. In Brave, turn on "Use Google services for push messaging" in its settings.
- **New order sound**: turn it on under **Orders**, **Sound and order settings**, each time you open admin, and keep that page open. It checks every 20 seconds.
- **Payment**: every new order is cash on delivery. If someone pays you on WhatsApp instead, tick **Paid** on the order. With your UPI ID in
  **Shop details**, customers can also pay their hisab by UPI from **Account**. The site can't see your bank, so check your UPI app before you mark it.
- **Udhaar**: nobody has to be switched on for it. The **Udhaar** tab adds up what each customer owes: every
  order that isn't paid, and old notebook or counter amounts you add. To add one for someone who owes nothing yet, search for them there. **Money received** pays the oldest entries first; what is left over waits for
  the next ones. **Send hisab** opens WhatsApp with the whole list.
  Khatabook has no way for other software to connect, so if you also use it, copy each order there yourself.
- **App**: customers can install the store from **Account** or the bottom of the store page. It updates by itself.
- **Sizes**: a product can have up to 12 sizes. Open it under **Products**, **Edit**, and tap **Add another size**. Each size has its own price and stock; customers see one product and tap the size.
- **Add flavour**: tap it next to a product, or **Add another flavour** while adding or editing one. Change the name and add a photo (**Take photo** opens the camera on a phone). **Turn photo** puts a sideways pack upright, and **Part missing? Keep more** brings back a part that was removed by mistake, such as the edge of a white pack. Sizes, prices and category are copied.
- **Delivery points**: list them under **Shop details**, one on each line, like a hostel gate. Customers tap one at checkout instead of typing an address.
- **Udhaar limit**: set the most a customer may owe under **Customers**. Over it, they can't order until they pay some. It counts everything unpaid in the **Udhaar** tab, not what is already in Khatabook.
- **Blocking**: tick **Blocked** under **Customers**. They can still log in and see their orders, but can't order or change one.
- **Finding orders**: under **Orders**, search by order number, name or phone, and choose the day, the time of day or the payment.
- **Sales report**: shows what sells most today, in the last 7 days and in the last 30 days, then your sales for any days you choose. Tap a bar to see only that day. **Download for Excel** saves the orders you are looking at.
- **Who has the app**: **Customers** shows "Has the app" once someone opens the installed app and is logged in. **Send app link** writes a WhatsApp message to the others.
- **Backup**: **Shop details**, then **Download backup**. The file holds customer details, so keep it private and out of GitHub.
  To put one back: `npx wrangler d1 execute DB --remote --file=backup.sql`. This replaces everything in the database with what is in the file. If it can't find `DB`, use the database's name from Cloudflare.
  Customers' PINs work again only with the same `APP_SECRET`.
- **Undo a database mistake**: Cloudflare keeps the last 7 days on the free plan. `npx wrangler d1 time-travel restore DB --timestamp=UNIX_TIME` puts the whole database back to that minute, so anything saved after it is lost.
- **Undo a bad release**: in Cloudflare open the project, then **Deployments**, and roll back to the version before. The database is not changed by this.
- **Logs**: each request writes one line with its kind, result and time taken (`ms`). That line never holds names, numbers or searches. Cloudflare's traces may record the full address of a request, including the owner's searches.

## For developers

Needs Node 22. Copy `.dev.vars.example` to `.dev.vars`, then `npm install` and `npm run dev`.

- `src/worker.js` server and database, `src/seed.js` starting catalogue (used once)
- `public/` the store; `admin.js` is the admin panel, `qr.js` is the [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) library (MIT), `art.js` draws products that have no photo, `cutout/` removes the background from new photos in the owner's browser (sources and licences in `cutout/LICENSES.txt`)
- `npm test` checks the server on a throwaway database. GitHub also runs it on every push (`.github/workflows/test.yml`); a failed run does not stop a release
- The Sales report is made with React, in `src/report.jsx`. After changing it, run `npm run build`, which writes `public/report.js`. Only admin loads that file, so the store stays quick on phones.
- **You may also like:** `public/suggest.js` says which products go together (milk with bread, agarbatti with camphor), by the words in their names. Add a word or a line there to teach it more. Once a day the server adds what at least two customers really bought together. What a customer looked at stays on their phone.
- **Habits:** for a logged-in customer, the server sends what they bought in their last 60 orders, on how many days and when. Their phone works out what is due again ("Time for your usual?"), which offers suit them, and moves back what they keep passing by. Only that customer gets their own list, and what they open or pass by never leaves their phone.
- **Delivery charge:** one amount for every delivered order, and a smaller one when the whole order is a single milk packet. Both are in **Shop details**. A product counts as milk by its name, unless the tick in **Edit** says otherwise.
- **Tell me when it's back:** a finished product has a **Tell me** button. When it is in stock again, it shows at the top of the store for the customers who tapped it, or whose order it was taken out of, until they buy it. **Products → Customers are waiting** lists what to restock first.
- **Delivery time:** **Shop details** holds when you deliver and the last order time for that day. The cart says whether an order comes today or tomorrow.
- **Offers** show the percentage from 15% off, and the rupees otherwise, strongest first.
- The store offers its app 5 seconds after someone opens it, again after 3 days, then once a week. It stops once the app is installed. See `offerApp` in `public/app.js`.
- **Something ran out:** turn off **In stock** next to a product in admin. If it is already in an order, tap **Item not available** there: it leaves the order, the total goes down, the store shows it as out of stock, and **Tell the customer** has the message ready.
- **Top of the home page:** turn on **Show at the top** next to a product in admin, up to 12. They fill the picture area in the order you turn them on: the first 3 with a photo, or up to 5 drawings if none has one. Ones out of stock wait until they are back. With none chosen, the store uses everything on discount, biggest saving first.
- **Festival wishes:** on festivals and national days the store changes its colours and greets people by itself. The calendar in Shop details switches a day off, moves it for that year, or shows how it looks. The dates are in `public/wishes.js`; those that follow the moon are listed up to 2032.
- **Home page banner:** in admin, under Shop details. Left empty, the store writes a line by itself.
- **Best sellers** on the home page come from the last 30 days of orders and are worked out once a day.
- `npm run demo` builds `demo/out`, a practice copy that runs entirely in the browser
