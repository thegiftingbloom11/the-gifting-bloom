import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { App, categoryRedirect, galleryRedirect, resolvePage } from "@/app";
import { BloomShell } from "@/components/bloom-shell";
import { Contact } from "@/components/bloom-content";
import { Gallery } from "@/components/bloom-gallery";
import { ProductCard, ProductPhotos } from "@/components/bloom-products";
import type { StoreData } from "@/lib/bloom-api";
import { studioCollection, withStudioCollection } from "@/lib/bloom-collection";
import { bouquetBuilderEnabled, matchesProductCategory, matchesProductColours } from "@/lib/bloom";
import { collectionPages, indexablePaths, matchesCollection } from "@/lib/bloom-seo";

const catalogue: StoreData = {
  products: studioCollection,
  categories: [],
  settings: {},
  reviews: [],
  reels: [],
  cloud: false,
};

describe("App routing", () => {
  it("emails the prefilled gift enquiry through Web3Forms and keeps inputs on failure", async () => {
    const events: unknown[] = [];
    vi.stubGlobal("dataLayer", events);
    const submit = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ success: false }, { status: 429 }))
      .mockResolvedValueOnce(Response.json({ success: true }));
    try {
      render(
        <MemoryRouter initialEntries={["/contact?gift=pocketful-of-sun"]}>
          <BloomShell store={catalogue} refreshStore={async () => {}}>
            <Contact />
          </BloomShell>
        </MemoryRouter>,
      );

      fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: "Test Customer" } });
      fireEvent.change(screen.getByLabelText(/email/i), { target: { value: "test@example.com" } });
      fireEvent.change(screen.getByLabelText(/phone/i), { target: { value: "9876543210" } });
      fireEvent.change(screen.getByLabelText(/needed by/i), { target: { value: "2026-12-01" } });
      const button = screen.getByRole("button", { name: "Send enquiry" });
      const address = screen.getByLabelText(/delivery address/i);
      expect(address).toBeRequired();
      fireEvent.click(button);
      expect(submit).not.toHaveBeenCalled();

      const deliveryAddress = "Flat 2, 18 Main Road\nUruli Kanchan, Pune, Maharashtra 412202";
      fireEvent.change(address, { target: { value: deliveryAddress } });
      fireEvent.click(button);
      expect(await screen.findByRole("alert")).toHaveTextContent("Please try again");
      expect(screen.getByLabelText(/full name/i)).toHaveValue("Test Customer");
      expect(events).toEqual([]);

      fireEvent.click(button);
      expect(await screen.findByRole("status")).toHaveTextContent("Your enquiry has been sent");
      expect(screen.getByLabelText(/full name/i)).toHaveValue("");
      expect(events).toEqual([
        expect.objectContaining({ event: "generate_lead", lead_type: "contact_form" }),
      ]);
      expect(JSON.stringify(events)).not.toMatch(/Test Customer|test@example.com|Flat 2/);
      const [url, request] = submit.mock.calls[1]!;
      expect(url).toBe("https://api.web3forms.com/submit");
      expect(request?.method).toBe("POST");
      expect(JSON.parse(String(request?.body))).toEqual({
        access_key: expect.stringMatching(/^[a-f0-9-]{36}$/),
        from_name: "The Gifting Bloom",
        subject: "The Gifting Bloom | Gift enquiry",
        name: "Test Customer",
        email: "test@example.com",
        phone: "9876543210",
        "Delivery address": deliveryAddress,
        "Needed by": "2026-12-01",
        message: "Hi! I'd like to ask about Sunflower Bouquet.",
      });
    } finally {
      submit.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("resolves the homepage and published gallery items", () => {
    expect(resolvePage("/", catalogue).status).toBe(200);
    expect(resolvePage("/product/pocketful-of-sun", catalogue).title).toBe("Sunflower Bouquet");
    expect(resolvePage("/admin", catalogue).noIndex).toBe(true);
  });

  it.each(collectionPages)(
    "renders $path as a crawlable collection with product links",
    (collection) => {
      const product = catalogue.products.find((item) =>
        matchesCollection(item, collection.filter),
      )!;
      const html = renderToStaticMarkup(
        <MemoryRouter initialEntries={[collection.path]}>
          <App initialStore={catalogue} requestOrigin="https://example.com" />
        </MemoryRouter>,
      );
      expect(html).toContain(`href="https://example.com${collection.path}"`);
      expect(html).toContain(`href="/product/${product.slug}"`);
      expect(html).toContain('"@type":"BreadcrumbList"');
    },
  );

  it("uses the same indexability and canonical paths for the sitemap and storefront", () => {
    const product = { ...studioCollection[0]!, slug: "fleur-été" };
    const demo = { ...product, slug: "demo", is_demo: true };
    const store = { ...catalogue, products: [product, demo] };
    const paths = indexablePaths(store);
    expect(paths).toContain("/product/fleur-%C3%A9t%C3%A9");
    expect(paths).not.toContain("/product/demo");
    expect(paths).not.toContain("/keychains");
    expect(paths).not.toContain("/admin");
    for (const path of paths) {
      const page = resolvePage(path, store);
      expect(page.status).toBe(200);
      expect(page.noIndex).toBeFalsy();
      expect(page.canonicalPath).toBe(path);
    }
  });

  it("renders real product fields in JSON-LD and canonicalizes query variants", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={["/product/pocketful-of-sun/?utm_source=demo"]}>
        <App initialStore={catalogue} requestOrigin="https://example.com" />
      </MemoryRouter>,
    );
    const json = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)?.[1];
    expect(json).toBeDefined();
    const product = JSON.parse(json!)["@graph"].find(
      (item: { "@type": string }) => item["@type"] === "Product",
    );
    expect(product).toMatchObject({
      name: "Sunflower Bouquet",
      url: "https://example.com/product/pocketful-of-sun",
    });
    expect(product.image.every((image: string) => image.startsWith("https://example.com/"))).toBe(
      true,
    );
    expect(product).not.toHaveProperty("offers");
    expect(product).not.toHaveProperty("aggregateRating");
    expect(html).toContain('rel="canonical" href="https://example.com/product/pocketful-of-sun"');
  });

  it("renders a collection without the shared navigation bar", () => {
    render(
      <MemoryRouter initialEntries={["/bouquets"]}>
        <App initialStore={catalogue} requestOrigin="https://example.com" />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("banner")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open menu" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Handmade Bouquets" })).toBeInTheDocument();
  });

  it("cycles bouquet card photos and opens the popup on the selected photo", () => {
    const product = catalogue.products.find(({ slug }) => slug === "royal-blue-tulip-bouquet")!;
    render(
      <MemoryRouter initialEntries={["/bouquets"]}>
        <App initialStore={catalogue} requestOrigin="https://example.com" />
      </MemoryRouter>,
    );
    const card = within(screen.getAllByRole("article")[0]!);
    fireEvent.click(card.getByRole("button", { name: "Next photo" }));
    expect(card.getByRole("img")).toHaveAttribute("src", product.images[0]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(card.getByRole("button", { name: "View " + product.name }));
    let popup = screen.getByRole("dialog", { name: product.name });
    expect(within(popup).getByAltText(product.name + ", product photo 2")).toHaveAttribute(
      "src",
      product.images[0],
    );
    fireEvent.click(within(popup).getByRole("button", { name: "Close" }));
    fireEvent.click(card.getByRole("button", { name: "Previous photo" }));
    fireEvent.click(card.getByRole("button", { name: "View gift" }));
    popup = screen.getByRole("dialog", { name: product.name });
    expect(within(popup).getByAltText(product.image_alt!)).toHaveAttribute(
      "src",
      product.image_url,
    );
    expect(within(popup).getByRole("link", { name: "Enquire about this gift" })).toHaveAttribute(
      "href",
      "/contact?gift=" + product.slug,
    );
  });

  it("rotates a visible product card and stops when an arrow is used", () => {
    const product = catalogue.products.find(({ slug }) => slug === "royal-blue-tulip-bouquet")!;
    let onIntersection: IntersectionObserverCallback;
    class CardObserver {
      constructor(callback: IntersectionObserverCallback) {
        onIntersection = callback;
      }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal("IntersectionObserver", CardObserver);
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    try {
      const { unmount } = render(
        <MemoryRouter>
          <ProductCard product={product} listId="bouquets" index={0} eager={false} />
        </MemoryRouter>,
      );
      act(() => {
        vi.advanceTimersByTime(4500);
      });
      expect(screen.getByRole("img")).toHaveAttribute("src", product.image_url);
      act(() => {
        onIntersection!(
          [{ isIntersecting: true, intersectionRatio: 1 } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
        vi.advanceTimersByTime(4500);
      });
      expect(screen.getByRole("img")).toHaveAttribute("src", product.images[0]);
      fireEvent.click(screen.getByRole("button", { name: "Previous photo" }));
      act(() => {
        vi.advanceTimersByTime(9000);
      });
      expect(screen.getByRole("img")).toHaveAttribute("src", product.image_url);
      expect(screen.getByRole("button", { name: "Play automatic photos" })).toBeInTheDocument();
      unmount();
    } finally {
      visibility.mockRestore();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("keeps the bouquet builder URL usable when the builder is paused", () => {
    expect(resolvePage("/customise", catalogue)).toMatchObject({
      title: bouquetBuilderEnabled ? "Design a bouquet" : "Contact",
      noIndex: !bouquetBuilderEnabled,
      status: 200,
    });
  });

  it("shows configured business details and a tap-to-call number in the footer", () => {
    const settings = { contact_address: "Studio address", contact_email: "gifts@example.com" };
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <BloomShell store={{ ...catalogue, settings }} refreshStore={async () => {}}>
          <main />
        </BloomShell>
      </MemoryRouter>,
    );
    expect(html).toContain("Studio address");
    expect(html).toContain('href="mailto:gifts@example.com"');
    expect(html).toContain('href="tel:+918767980311"');
    expect(html).not.toContain(">Discover<");
  });

  it("shows the business address and email in Contact and the footer with blank settings", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <BloomShell
          store={{ ...catalogue, settings: { contact_address: " ", contact_email: "" } }}
          refreshStore={async () => {}}
        >
          <Contact />
        </BloomShell>
      </MemoryRouter>,
    );
    expect(html.match(/Uruli Kanchan, Pune - 412202, Maharashtra/g)).toHaveLength(2);
    expect(html.match(/href="mailto:thegiftingbloom11@gmail\.com"/g)).toHaveLength(2);
  });

  it("uses studio photographs and keeps existing mini gift links working", () => {
    const categories = new Set(studioCollection.map((product) => product.category));
    expect(categories.size).toBe(7);
    expect(studioCollection.every((product) => product.image_url && !product.is_demo)).toBe(true);
    expect(
      studioCollection.filter((product) => matchesProductCategory(product.category, "mini-gifts")),
    ).toHaveLength(38);
    const photos = studioCollection.flatMap(({ image_url, images }) => [image_url, ...images]);
    expect(new Set(photos).size).toBe(111);
  });

  it("shows the ivory-wrap sunflower bouquet carousel in the requested order", () => {
    const bouquet = studioCollection.find(
      ({ slug }) => slug === "sunflower-daisy-bouquet-ivory-wrap",
    )!;
    expect(bouquet.category).toBe("bouquets");
    render(
      <MemoryRouter>
        <ProductCard product={bouquet} listId="bouquets" index={0} eager={false} />
      </MemoryRouter>,
    );
    const next = screen.getByRole("button", { name: "Next photo" });
    const photo = screen.getByRole("img");
    expect(photo).toHaveAttribute(
      "src",
      expect.stringContaining("/collection/sunflower-daisy-bouquet-ivory-wrap.jpg"),
    );
    fireEvent.click(next);
    expect(photo).toHaveAttribute(
      "src",
      expect.stringContaining("/collection/sunflower-daisy-bouquet-ivory-wrap-close-up.jpg"),
    );
    fireEvent.click(next);
    expect(photo).toHaveAttribute(
      "src",
      expect.stringContaining("/collection/sunflower-daisy-bouquet-ivory-wrap-angle.jpg"),
    );
  });

  it("keeps both royal blue tulip bouquet photos on the same product", () => {
    const bouquet = studioCollection.find(({ slug }) => slug === "royal-blue-tulip-bouquet")!;
    expect(bouquet.category).toBe("bouquets");
    expect(bouquet.image_url).toContain("/collection/royal-blue-tulip-bouquet.jpg");
    expect(bouquet.images).toEqual([
      expect.stringContaining("/collection/royal-blue-tulip-bouquet-angle.jpg"),
    ]);
  });

  it("groups the extra bouquet and pooja aasan photos under their existing products", () => {
    const bouquet = studioCollection.find(({ slug }) => slug === "blue-lily-photo-bouquet")!;
    const aasan = studioCollection.find(({ slug }) => slug === "pearl-trimmed-floral-rangoli")!;
    expect(bouquet.images).toEqual([
      expect.stringContaining("/collection/blue-lily-photo-bouquet-close-up.jpg"),
      expect.stringContaining("/collection/blue-lily-photo-bouquet-handheld.jpg"),
    ]);
    expect(aasan.images).toEqual([
      expect.stringContaining("/collection/pearl-trimmed-floral-rangoli-outdoor.jpg"),
      expect.stringContaining("/collection/pearl-trimmed-floral-pooja-aasan-with-idol.jpg"),
    ]);
  });

  it("lists each wrapped tulip in Single Flowers with its own photo", () => {
    const tulips = studioCollection.filter(({ slug }) => slug.startsWith("wrapped-tulip-"));
    expect(tulips.map(({ slug }) => slug.replace("wrapped-tulip-", ""))).toEqual([
      "red",
      "pink",
      "chocolate-brown",
      "ivory-blush",
      "pink-lavender",
      "royal-blue",
      "lavender",
      "yellow",
    ]);
    tulips.forEach((product) => {
      expect(product.category).toBe("single-flowers");
      expect(product.image_url).toContain("/collection/" + product.slug + ".jpg");
      expect(product.images).toEqual([]);
      expect(resolvePage("/product/" + product.slug, catalogue)).toMatchObject({
        status: 200,
        title: product.name,
      });
    });
  });

  it("shows only the selected tulip photo when opening an individual tulip", () => {
    const product = studioCollection.find(({ slug }) => slug === "wrapped-tulip-red")!;
    render(<ProductPhotos product={product} />);
    expect(screen.getByRole("img")).toHaveAttribute("src", product.image_url);
    expect(screen.queryByRole("group", { name: "Product photos" })).not.toBeInTheDocument();
  });

  it("shows homepage collection gifts in their requested positions with their photos", () => {
    const markup = document.createElement("div");
    markup.innerHTML = renderToStaticMarkup(
      <MemoryRouter>
        <BloomShell store={catalogue} refreshStore={async () => {}}>
          <Gallery embedded />
        </BloomShell>
      </MemoryRouter>,
    );
    const section = markup.querySelector<HTMLElement>("#collection")!;
    const collection = within(section);
    expect(collection.getByRole("heading", { name: "Find a bloom to give." })).toHaveTextContent(
      "Find a bloom to give.",
    );
    expect(collection.getByRole("link", { name: "Car Dashboard Pots" })).toHaveAttribute(
      "href",
      "/car-dashboard-pots",
    );
    const cards = section.querySelectorAll("article");
    const cardFor = (slug: string) =>
      section.querySelector(`article[data-product-slug="${slug}"]`)!;
    expect(
      cardFor("wrapped-tulips-assorted-colours").querySelector('button[aria-label="Next photo"]'),
    ).toBeNull();
    expect(
      cardFor("blue-lily-photo-bouquet").querySelector('button[aria-label="Next photo"]'),
    ).not.toBeNull();
    expect(
      cardFor("wrapped-tulip-chocolate-brown").querySelector('button[aria-label="Next photo"]'),
    ).toBeNull();
    expect(
      cardFor("pearl-trimmed-floral-rangoli").querySelector('button[aria-label="Next photo"]'),
    ).not.toBeNull();
    const gifts = [
      [
        0,
        "Wrapped Tulips – Assorted Colours",
        "wrapped-tulips-assorted-colours",
        "wrapped-tulip-colour-gallery",
      ],
      [1, "Personalised Blue Lily Photo Bouquet", "blue-lily-photo-bouquet"],
      [2, "Mixed Lily and Tulip Bouquet", "mixed-lily-tulip-bouquet"],
      [3, "Red Pearl Flower Bouquet", "red-pearl-flower-bouquet"],
      [2, "Sunflower Bouquet", "pocketful-of-sun", "sunflower-bouquet-angle"],
      [3, "Lavender Lily Bouquet with Peach Ribbon", "lavender-lily-bouquet-peach-ribbon"],
      [4, "Wrapped Chocolate Brown Tulip", "wrapped-tulip-chocolate-brown"],
      [5, "Wrapped Ivory and Blush Tulip", "wrapped-tulip-ivory-blush"],
      [6, "Wrapped Pink and Lavender Tulip", "wrapped-tulip-pink-lavender"],
      [7, "Wrapped Royal Blue Tulip", "wrapped-tulip-royal-blue"],
      [8, "Wrapped Red Tulip", "wrapped-tulip-red"],
      [9, "Wrapped Pink Tulip", "wrapped-tulip-pink"],
      [10, "Wrapped Lavender Tulip", "wrapped-tulip-lavender"],
      [11, "Wrapped Yellow Tulip", "wrapped-tulip-yellow"],
      [12, "Sunflower and Daisy Bouquet with Gold Bow", "sunflower-daisy-bouquet-gold-bow"],
      [13, "Sunflower and Daisy Bouquet in Pink Mesh", "sunflower-daisy-bouquet-pink-mesh"],
      [14, "Royal Blue Tulip Bouquet", "royal-blue-tulip-bouquet"],
      [15, "Cherry Bow Keychain", "cherry-bow-keychain"],
      [16, "Red and Lavender Tulip Keychain", "red-lavender-tulip-keychain"],
      [17, "Pink and Yellow Tulip Bow Keychain", "pink-yellow-tulip-bow-keychain"],
      [18, "Chocolate Brown Lily Keychain", "chocolate-brown-lily-keychain"],
      [19, "Blush Flower Dashboard Pot", "blush-flower-dashboard-pot"],
      [20, "Red Hibiscus Stem", "red-hibiscus-stem"],
      [21, "Pearl-Trimmed Floral Pooja Aasan", "pearl-trimmed-floral-rangoli"],
    ] as const;
    gifts.forEach(([index, name, slug, photo = slug]) => {
      const cardElement = section.querySelector(`article[data-product-slug="${slug}"]`);
      expect(cardElement).not.toBeNull();
      const card = within(cardElement as HTMLElement);
      const href = "/product/" + slug;
      expect(card.getByRole("link", { name })).toHaveAttribute("href", href);
      expect(card.getByRole("img")).toHaveAttribute(
        "src",
        expect.stringContaining("/collection/" + photo + ".jpg"),
      );
      expect(resolvePage(href, catalogue)).toMatchObject({ status: 200, title: name });
    });
    expect(
      collection
        .getAllByText("Most Selling")
        .map((badge) => badge.closest("article")?.dataset["productSlug"]),
    ).toEqual([
      "pocketful-of-sun",
      "lavender-lily-bouquet-peach-ribbon",
      "sunflower-daisy-bouquet-pink-mesh",
      "lavender-letter",
      "kraft-sunflower-daisy-bouquet",
    ]);
  });

  it("shows the tulip group photo first on the Single Flowers page too", () => {
    render(
      <MemoryRouter initialEntries={["/single-flowers"]}>
        <App initialStore={catalogue} requestOrigin="https://example.com" />
      </MemoryRouter>,
    );
    const firstCard = within(screen.getAllByRole("article")[0]!);
    expect(firstCard.getByRole("heading", { level: 3 })).toHaveTextContent(
      "Wrapped Tulips – Assorted Colours",
    );
    expect(firstCard.getByRole("img")).toHaveAttribute(
      "src",
      expect.stringContaining("/collection/wrapped-tulip-colour-gallery.jpg"),
    );
  });

  it("keeps live catalogue entries without duplicating studio products or returning old demos", () => {
    const original = studioCollection[0]!;
    const cloudEdit = { ...original, id: "cloud-product", name: "Live sunflower bouquet" };
    const demo = { ...original, id: "demo-product", slug: "old-demo", is_demo: true };
    const result = withStudioCollection([cloudEdit, demo]);
    expect(result).toHaveLength(studioCollection.length);
    expect(result[0]).toEqual(cloudEdit);
  });

  it("shows studio alternate photos when the live product has no gallery of its own", () => {
    const product = studioCollection.find(({ slug }) => slug === "lavender-letter")!;
    const liveProduct = { ...product, id: "cloud-lavender", images: [] };
    const liveGallery = { ...liveProduct, images: ["https://example.com/lavender-detail.jpg"] };
    const findProduct = (catalogue: typeof studioCollection) =>
      catalogue.find(({ slug }) => slug === product.slug);

    expect(findProduct(withStudioCollection([liveProduct]))).toEqual({
      ...liveProduct,
      images: product.images,
    });
    expect(findProduct(withStudioCollection([liveGallery]))).toEqual(liveGallery);
  });

  it("redirects the legacy gallery URL with its occasion filter", () => {
    expect(galleryRedirect(new URL("https://example.com/shop?occasion=Just%20Because"))).toBe(
      "/?occasion=Just+Because#collection",
    );
  });

  it("redirects old category URLs to clean collection paths", () => {
    expect(categoryRedirect(new URLSearchParams("category=car-dashboard-pots"))).toBe(
      "/car-dashboard-pots",
    );
    expect(
      galleryRedirect(new URL("https://example.com/shop?category=bouquets&occasion=Birthdays")),
    ).toBe("/bouquets?occasion=Birthdays");
    expect(
      categoryRedirect(new URLSearchParams("category=bouquets&gift=pocketful-of-sun")),
    ).toBeUndefined();
  });

  it("finds typed colours in catalogue descriptions and recognises named shades", () => {
    const reds = studioCollection.filter((product) => matchesProductColours(product, "  rEd  "));
    expect(reds.map(({ slug }) => slug)).toEqual(
      expect.arrayContaining([
        "wrapped-red-lily",
        "red-lily-bouquet",
        "burgundy-lily-bouquet",
        "red-green-single-diya-holder",
        "red-yellow-diya-holders",
        "shubh-labh-hangings",
      ]),
    );
    expect(reds.map(({ slug }) => slug)).not.toContain("wrapped-pink-lily");
  });

  it("matches each colour in a typed combination", () => {
    const redAndGreen = studioCollection.filter((product) =>
      matchesProductColours(product, "Red & green"),
    );
    expect(redAndGreen.map(({ slug }) => slug)).toContain("red-green-diya-holders");
    expect(redAndGreen.map(({ slug }) => slug)).not.toContain("wrapped-red-lily");
    expect(studioCollection.some((product) => matchesProductColours(product, "unlisted"))).toBe(
      false,
    );
  });

  it.each([
    "/cart",
    "/checkout",
    "/wishlist",
    "/order-confirmation",
    "/shipping-policy",
    "/return-refund-policy",
  ])("returns not found for %s", (path) => expect(resolvePage(path, catalogue).status).toBe(404));
});
