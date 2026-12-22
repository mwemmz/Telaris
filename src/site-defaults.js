// What the public site shows before the owner has edited anything, and what "Load starter content" writes.
export const STATIC_IMAGES = [
  "/img/p_onestudio.jpg", "/img/p_websitesfound.jpg", "/img/p_brand.jpg",
  "/img/p_social.jpg", "/img/p_systems.jpg", "/img/p_automation.jpg",
];

export const DEFAULT_SETTINGS = {
  hero_line1: "Design it. Build it.",
  hero_line2: "Let it run itself.",
  hero_lead: "Telaris is a studio for the things a modern business needs: posters and brands people remember, websites that get found, systems built around how you work, and automation that takes the busywork off your hands.",
  hero_image: "/img/p_onestudio.jpg",
  hero_image_alt: "Telaris poster: one studio, every digital need",
  footer: "Design, brand, build and automate for businesses in Lusaka, Zambia.",
  whatsapp: "", email: "", facebook: "", instagram: "", tiktok: "", linkedin: "",
};

// [title, body, image, size, style, link, link_label]
export const DEFAULT_SERVICES = [
  ["Websites that get you found", "Fast, clear sites that turn visitors into customers, built for phones first.", "/img/p_websitesfound.jpg", "feature", "plain", "", ""],
  ["Brand kits", "Logo, colours, type and templates you can reuse everywhere.", "/img/p_brand.jpg", "half", "plain", "", ""],
  ["Social media", "Designs and calendars that keep your business showing up.", "/img/p_social.jpg", "half", "plain", "", ""],
  ["Posters and graphic design", "Posters and flyers made to be seen and remembered.", "/img/p_onestudio.jpg", "third", "pattern", "", ""],
  ["Business systems", "Records, bookings and reports built around your process.", "/img/p_systems.jpg", "third", "soft", "", ""],
  ["Automation", "Invoices, reminders and replies handled for you.", "/img/p_automation.jpg", "third", "accent", "#auto", "See a flow"],
];

export const DEFAULT_STEPS = [
  ["Talk", "We learn what you sell and what slows you down, then send a plan in plain language."],
  ["Build", "You see the work as it takes shape, so changes happen early."],
  ["Hand over", "You get everything we made, plus a walkthrough so you can run it yourself."],
];
