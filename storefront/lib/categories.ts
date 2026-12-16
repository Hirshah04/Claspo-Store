export interface Category {
  id: string
  name: string
  slug: string
  description?: string
  imageUrl?: string
  badge?: string
  displayOrder?: number
}

export const DEFAULT_CLASPO_CATEGORIES: Category[] = [
  {
    id: "cat_home_storage",
    name: "Home Storage & Organization",
    slug: "home-storage-organization",
    description: "Declutter living spaces with vacuum storage bags, adhesive hooks, and space-saving organization essentials.",
    imageUrl: "https://images.unsplash.com/photo-1584622650111-993a426fbf0a?q=80&w=800",
    badge: "Space Saver",
    displayOrder: 1,
  },
  {
    id: "cat_cleaning_utility",
    name: "Cleaning & Utility",
    slug: "cleaning-utility",
    description: "Effortless cleaning tools, microfiber cloths, plush fleece towels, and reusable everyday utilities.",
    imageUrl: "https://images.unsplash.com/photo-1581578731548-c64695cc6952?q=80&w=800",
    badge: "Daily Utility",
    displayOrder: 2,
  },
  {
    id: "cat_bathroom_accessories",
    name: "Bathroom Accessories",
    slug: "bathroom-accessories",
    description: "High-efficiency water shower filters and bathroom essentials engineered for cleaner, healthier living.",
    imageUrl: "https://images.unsplash.com/photo-1584622781564-1d987f7333c1?q=80&w=800",
    badge: "Waterproof",
    displayOrder: 3,
  },
  {
    id: "cat_automotive_accessories",
    name: "Automotive Accessories",
    slug: "automotive-accessories",
    description: "Complete car care kits and detailing accessories designed to keep your vehicle spotless and protected.",
    imageUrl: "https://images.unsplash.com/photo-1607860108855-64acf2078ed9?q=80&w=800",
    badge: "Auto Care",
    displayOrder: 4,
  },
]

export const DEFAULT_CATEGORY_NAMES = DEFAULT_CLASPO_CATEGORIES.map((c) => c.name)
