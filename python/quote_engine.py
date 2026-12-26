import sys
import json
import math
import re


class QuotationGenerator:
    def __init__(self, custom_rates=None, tech_prefs=None):
        rates = custom_rates or {}
        self.tech_prefs = tech_prefs or {}
        self.qa_price = int(rates.get("qa_deploy", 4000))

        self.feature_catalog = [
            {
                "key": "ui_ux",
                "keywords": ["ui", "ux", "design", "figma", "landing", "website", "frontend", "react", "responsive"],
                "title": "UI/UX Design & Responsive Frontend",
                "description": "Modern responsive interface design, component architecture, and mobile-first styling.",
                "base_price": int(rates.get("ui_ux", 8000)),
                "days": 5,
            },
            {
                "key": "auth",
                "keywords": ["auth", "login", "signup", "user", "role", "account", "otp", "security"],
                "title": "User Authentication & Role Management",
                "description": "Secure login/signup flow, JWT authentication, and role-based access control.",
                "base_price": int(rates.get("auth", 5000)),
                "days": 3,
            },
            {
                "key": "ecommerce",
                "keywords": ["ecommerce", "shop", "cart", "product", "store", "order", "catalog"],
                "title": "E-Commerce Storefront & Cart System",
                "description": "Product catalog, search/filters, shopping cart, and order management workflow.",
                "base_price": int(rates.get("ecommerce", 15000)),
                "days": 7,
            },
            {
                "key": "payment",
                "keywords": ["payment", "razorpay", "stripe", "upi", "checkout", "billing", "invoice", "subscription"],
                "title": "Payment Gateway & Billing Integration",
                "description": "Razorpay/UPI checkout integration, payment verification, and automated receipts.",
                "base_price": int(rates.get("payment", 7000)),
                "days": 3,
            },
            {
                "key": "admin",
                "keywords": ["admin", "dashboard", "analytics", "report", "chart", "panel", "crm", "saas"],
                "title": "Admin Dashboard & Analytics Panel",
                "description": "Centralized admin portal with CRUD controls, live metrics, and data reporting.",
                "base_price": int(rates.get("admin", 12000)),
                "days": 6,
            },
            {
                "key": "backend",
                "keywords": ["backend", "api", "database", "mongodb", "sql", "node", "server", "crud"],
                "title": "Backend API & Database Architecture",
                "description": "Scalable REST APIs, database schema design, and secure data persistence.",
                "base_price": int(rates.get("backend", 10000)),
                "days": 5,
            },
            {
                "key": "mobile",
                "keywords": ["mobile", "app", "android", "ios", "flutter", "react native"],
                "title": "Mobile Application Development",
                "description": "Cross-platform mobile app build with smooth navigation and API sync.",
                "base_price": int(rates.get("mobile", 20000)),
                "days": 10,
            },
            {
                "key": "booking",
                "keywords": ["booking", "appointment", "calendar", "slot", "schedule", "hotel", "clinic"],
                "title": "Booking & Scheduling Engine",
                "description": "Real-time slot availability, booking confirmations, and calendar management.",
                "base_price": int(rates.get("booking", 10000)),
                "days": 5,
            },
            {
                "key": "messaging",
                "keywords": ["chat", "message", "notification", "email", "whatsapp", "sms", "reminder"],
                "title": "Notifications & Messaging Automation",
                "description": "Automated Email/WhatsApp alerts, status updates, and real-time notifications.",
                "base_price": int(rates.get("messaging", 6000)),
                "days": 3,
            },
            {
                "key": "ai",
                "keywords": ["ai", "chatbot", "gpt", "gemini", "ml", "automation", "scraper"],
                "title": "AI / Automation Module Integration",
                "description": "Smart automation workflow, data processing, and AI-assisted features.",
                "base_price": int(rates.get("ai", 14000)),
                "days": 6,
            },
            {
                "key": "seo",
                "keywords": ["seo", "blog", "cms", "content", "portfolio"],
                "title": "SEO Optimization & Content Management",
                "description": "On-page SEO setup, fast-loading pages, and easy content updates.",
                "base_price": int(rates.get("seo", 4500)),
                "days": 2,
            },
        ]

    def _round_price(self, amount):
        return int(math.ceil(amount / 500.0) * 500)

    def _format_timeline(self, total_days):
        weeks = max(1, math.ceil(total_days / 5))
        if weeks == 1:
            return "1 Week"
        return f"{weeks - 1}-{weeks} Weeks"

    def _detect_multipliers(self, req_text):
        urgency_words = ["urgent", "asap", "immediately", "rush", "fast track", "1 week", "quick"]
        enterprise_words = ["enterprise", "multi-tenant", "high traffic", "scalable", "microservices", "custom erp"]

        is_urgent = any(w in req_text for w in urgency_words)
        is_enterprise = any(w in req_text for w in enterprise_words)

        multiplier = 1.0
        if is_urgent:
            multiplier *= 1.25
        if is_enterprise:
            multiplier *= 1.35

        return multiplier, is_urgent, is_enterprise

    def _recommend_tech_stack(self, req_text):
        p = self.tech_prefs
        stack = []

        if any(w in req_text for w in ["seo", "blog", "ecommerce", "landing", "next"]):
            stack.append(p.get("seoFrontend", "Next.js"))
        else:
            stack.append(p.get("webFrontend", "React.js"))

        stack.append(p.get("styling", "Tailwind CSS"))

        if any(w in req_text for w in ["mobile", "android", "ios"]):
            stack.append(p.get("mobile", "React Native / Flutter"))

        stack.append(p.get("backend", "Node.js & Express"))

        if any(w in req_text for w in ["sql", "postgres", "erp", "finance", "accounting"]):
            stack.append(p.get("sqlDatabase", "PostgreSQL"))
        else:
            stack.append(p.get("database", "MongoDB"))

        if any(w in req_text for w in ["ai", "ml", "python", "automation"]):
            stack.append(p.get("aiAutomation", "Python"))

        return list(dict.fromkeys(item.strip() for item in stack if item and item.strip()))

    def _build_milestones(self, total_amount):
        adv = self._round_price(total_amount * 0.30)
        mid = self._round_price(total_amount * 0.40)
        final = max(0, total_amount - adv - mid)
        return [
            {"stage": "Project Kickoff (Advance)", "percentage": 30, "amount": adv},
            {"stage": "Mid-Way Demo & Review", "percentage": 40, "amount": mid},
            {"stage": "Final Delivery & Handover", "percentage": 30, "amount": final},
        ]

    def _build_package(self, label, base_items, total_days, tier_multiplier, min_budget, client_name, extra_item=None):
        items = []
        for item in base_items:
            items.append({
                "title": item["title"],
                "description": item["description"],
                "price": self._round_price(item["price"] * tier_multiplier),
            })

        if extra_item:
            items.append(extra_item)

        current_total = sum(i["price"] for i in items)
        if current_total < min_budget:
            scale = min_budget / current_total
            for i in items:
                i["price"] = self._round_price(i["price"] * scale)

        subtotal = sum(i["price"] for i in items)
        feature_names = ", ".join(i["title"] for i in items[:3])
        scope = (
            f"[{label}] End-to-end solution for {client_name or 'the client'} covering {feature_names}, "
            f"and production deployment with clean handover."
        )

        return {
            "label": label,
            "projectScope": scope,
            "timeline": self._format_timeline(total_days),
            "items": items,
            "milestones": self._build_milestones(subtotal),
        }

    def generate(self, client_name, requirement, min_amount=10000):
        req_text = (requirement or "").lower()
        min_budget = max(3000, int(float(min_amount or 10000)))

        multiplier, is_urgent, is_enterprise = self._detect_multipliers(req_text)
        matched_items = []
        total_days = 0

        for feature in self.feature_catalog:
            if any(re.search(r'\b' + re.escape(kw) + r'\b', req_text) or kw in req_text for kw in feature["keywords"]):
                matched_items.append({
                    "title": feature["title"],
                    "description": feature["description"],
                    "price": int(feature["base_price"] * multiplier),
                })
                total_days += feature["days"]

        if len(matched_items) < 2:
            defaults = [
                {
                    "title": "UI/UX Design & Frontend Development",
                    "description": "Clean, responsive user interface tailored to your brand and workflow.",
                    "price": int(8000 * multiplier),
                    "days": 5,
                },
                {
                    "title": "Core Application Logic & Database",
                    "description": "Backend APIs, database modeling, and full CRUD operations.",
                    "price": int(10000 * multiplier),
                    "days": 5,
                },
            ]
            existing = {i["title"] for i in matched_items}
            for d in defaults:
                if d["title"] not in existing:
                    matched_items.append({"title": d["title"], "description": d["description"], "price": d["price"]})
                    total_days += d["days"]

        matched_items.append({
            "title": "QA Testing, Deployment & Handover",
            "description": "End-to-end testing, production deployment, and 15-day post-launch support.",
            "price": int(self.qa_price * multiplier),
            "days": 2,
        })
        total_days += 2
        matched_items = matched_items[:6]

        basic_items = matched_items[:3] if len(matched_items) > 3 else matched_items
        pro_extra = {
            "title": "Priority Support, Speed Optimization & CI/CD",
            "description": "60-day priority support, automated backups, performance tuning, and analytics.",
            "price": self._round_price(8000 * multiplier),
        }

        packages = {
            "basic": self._build_package("Basic (MVP)", basic_items, max(5, int(total_days * 0.7)), 0.8, min_budget, client_name),
            "standard": self._build_package("Standard (Recommended)", matched_items, total_days, 1.0, min_budget, client_name),
            "pro": self._build_package("Pro (Full-Scale)", matched_items, int(total_days * 1.25), 1.25, min_budget, client_name, pro_extra),
        }

        terms = [
            "Includes 2 rounds of free UI/feature revisions per milestone.",
            "Domain, cloud hosting, SSL, and 3rd-party API/SMS costs are billed directly to the client.",
            "Source code ownership transfers 100% to the client upon final milestone settlement.",
            "Quotation is valid for 15 days from the date of issue.",
        ]
        if is_urgent:
            terms.insert(0, "Includes 25% Rush Delivery Priority Fee for accelerated timeline.")

        return {
            "urgencyApplied": is_urgent,
            "complexityLevel": "Enterprise" if is_enterprise else "Standard",
            "techStack": self._recommend_tech_stack(req_text),
            "terms": terms,
            "packages": packages,
        }


if __name__ == "__main__":
    try:
        raw_input = sys.stdin.read()
        data = json.loads(raw_input) if raw_input.strip() else {}

        generator = QuotationGenerator(
            custom_rates=data.get("rateCard"),
            tech_prefs=data.get("techStackPreferences"),
        )
        result = generator.generate(
            client_name=data.get("clientName", "Client"),
            requirement=data.get("requirement", ""),
            min_amount=data.get("minAmount", 10000),
        )
        print(json.dumps(result))
    except Exception as e:
        print(f"Error: {str(e)}", file=sys.stderr)
        sys.exit(1)