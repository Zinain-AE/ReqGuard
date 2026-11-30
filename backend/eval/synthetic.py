"""Seeded synthetic data for the NFR-01 timings (Step 13): client messages and a Python repository.

Both are generated, not hand-labelled: they measure how long the pipeline takes, not how well it works.
The same seed always gives the same data, so timings of two runs compare the same input.
"""

import hashlib
import io
import random
import tarfile
from datetime import UTC, datetime, timedelta

# ---------- messages ----------

# (English, Bangla) nouns filled into the templates
ITEMS = [
    ("orders", "অর্ডার"),
    ("invoices", "ইনভয়েস"),
    ("products", "প্রোডাক্ট"),
    ("customers", "কাস্টমার"),
    ("payments", "পেমেন্ট"),
    ("deliveries", "ডেলিভারি"),
    ("employees", "কর্মী"),
    ("bookings", "বুকিং"),
    ("reports", "রিপোর্ট"),
    ("tickets", "টিকেট"),
]

# One requirement sentence per template, in English, Banglish and Bangla
TEMPLATES = [
    (
        "The admin must be able to export all {item} as a CSV file.",
        "Admin {item} gulo CSV file e export korte parbe.",
        "অ্যাডমিন সব {item_bn} CSV ফাইলে এক্সপোর্ট করতে পারবে।",
    ),
    (
        "Users should be able to search {item} by name and date.",
        "User ra name ar date diye {item} search korte parbe.",
        "ব্যবহারকারীরা নাম আর তারিখ দিয়ে {item_bn} খুঁজতে পারবে।",
    ),
    (
        "The {item} page must load within {n} seconds.",
        "{item} page ta {n} second er moddhe load hote hobe.",
        "{item_bn} পেজ {n} সেকেন্ডের মধ্যে লোড হতে হবে।",
    ),
    (
        "The manager needs to approve new {item} before they go live.",
        "Notun {item} live howar age manager approve korbe, eta lagbe.",
        "নতুন {item_bn} চালু হওয়ার আগে ম্যানেজার অনুমোদন দেবে, এটা লাগবে।",
    ),
    (
        "The system must send an SMS when {item} are updated.",
        "{item} update hole customer er kache SMS jabe.",
        "{item_bn} আপডেট হলে গ্রাহকের কাছে এসএমএস যাবে।",
    ),
    (
        "Only admins should be able to delete {item}.",
        "Shudhu admin {item} delete korte parbe.",
        "শুধু অ্যাডমিন {item_bn} মুছতে পারবে।",
    ),
    (
        "The system must keep a history of changes to {item} for {n} months.",
        "{item} er change history {n} mash rakhte hobe.",
        "{item_bn} এর পরিবর্তনের ইতিহাস {n} মাস রাখতে হবে।",
    ),
    (
        "Users must be able to print {item} as PDF.",
        "{item} PDF hisebe print kora jabe.",
        "{item_bn} PDF হিসেবে প্রিন্ট করা যাবে।",
    ),
    (
        "The dashboard should show the total {item} of today.",
        "Dashboard e ajker total {item} dekhate hobe.",
        "ড্যাশবোর্ডে আজকের মোট {item_bn} দেখাতে হবে।",
    ),
    (
        "We need a daily email summary of new {item}.",
        "Protidin notun {item} er email summary lagbe.",
        "প্রতিদিন নতুন {item_bn} এর ইমেইল সারাংশ লাগবে।",
    ),
    (
        "The {item} list must support filtering by status.",
        "{item} list e status diye filter korte hobe.",
        "{item_bn} তালিকা স্ট্যাটাস দিয়ে ফিল্টার করা যাবে।",
    ),
    (
        "Staff must be able to upload {item} in bulk from Excel.",
        "Staff Excel theke {item} bulk upload korte parbe.",
        "স্টাফ এক্সেল থেকে একসাথে {item_bn} আপলোড করতে পারবে।",
    ),
]

SMALL_TALK = {
    "en": ["Thanks!", "Good morning team.", "ok noted", "Hope you are doing well."],
    "banglish": ["accha bhai", "thik ache, dhonnobad", "kemon achen sobai?"],
    "bn": ["ধন্যবাদ", "ঠিক আছে", "সবাই কেমন আছেন?"],
}
LANGUAGES = ("en", "banglish", "bn")
LANGUAGE_WEIGHTS = (0.4, 0.35, 0.25)
SOURCES = (("slack", "#client"), ("whatsapp", "Client group"), ("gmail", "Project email"), ("jira", "PRJ-1"))


def _sentence(rng: random.Random, language: str) -> str:
    item, item_bn = rng.choice(ITEMS)
    template = rng.choice(TEMPLATES)[LANGUAGES.index(language)]
    return template.format(item=item, item_bn=item_bn, n=rng.choice((2, 3, 5, 6, 12)))


def make_messages(count: int = 200, seed: int = 13) -> list[dict]:
    """`count` messages in the shape of data/conversations.json messages (without gold labels)."""
    rng = random.Random(seed)
    start = datetime(2026, 10, 1, 9, 0, tzinfo=UTC)
    messages = []
    for n in range(count):
        language = rng.choices(LANGUAGES, LANGUAGE_WEIGHTS)[0]
        if rng.random() < 0.1:
            parts = [rng.choice(SMALL_TALK[language])]
        else:
            parts = [_sentence(rng, language) for _ in range(rng.choice((1, 1, 2)))]
            if rng.random() < 0.3:
                parts.insert(0, rng.choice(SMALL_TALK[language]))
        source, channel = rng.choice(SOURCES)
        messages.append(
            {
                "id": f"syn-m{n + 1}",
                "source": source,
                "channel": channel,
                "author": "Client",
                "sent_at": (start + timedelta(minutes=37 * n)).isoformat(),
                "language": language,
                "text": " ".join(parts),
                "gold": [],
            }
        )
    return messages


# ---------- repository ----------

PACKAGES = [
    "orders", "payments", "delivery", "users", "reports", "inventory", "notifications", "auth", "billing",
    "catalog", "reviews", "coupons", "shipping", "refunds", "analytics", "search", "cart", "wishlist", "support",
    "admin",
]  # fmt: skip
VERBS = [
    "create", "update", "delete", "export", "load", "validate", "notify", "schedule", "sync", "audit", "archive",
    "approve", "search", "summarize", "print", "upload", "filter", "merge", "restore",
]  # fmt: skip
MODULES_PER_PACKAGE = 20  # __init__.py + 19 modules
TEST_FILES_PER_PACKAGE = 5


def _module(package: str, verb: str, rng: random.Random, revision: int) -> str:
    sibling = rng.choice([v for v in VERBS if v != verb])
    lines = [
        f'"""{verb.title()} {package}: the {verb} step of the {package} module."""',
        "",
        "import json",
        f"from app.{package} import {sibling}",
        "",
    ]
    for k in range(4):
        doc = f"{verb.title()} {package} record {k} and return the result."
        lines += [
            f"def {verb}_{package}_{k}(record: dict) -> dict:",
            f'    """{doc}"""',
        ]
        if rng.random() < 0.1:
            lines.append(f"    # REQ-{rng.randint(1, 30):03d}")
        lines += [
            f"    result = {sibling}.{sibling}_{package}_{k}(record) if record else {{}}",
            f"    return json.loads(json.dumps(result)) | {{'step': '{verb}', 'revision': {revision}}}",
            "",
        ]
    return "\n".join(lines) + "\n"


def _test_file(package: str, verbs: list[str]) -> str:
    lines = [f'"""Tests for the {package} module."""', ""]
    lines += [f"from app.{package} import {v}" for v in verbs]
    lines.append("")
    for v in verbs:
        lines += [
            f"def test_{v}_{package}_returns_a_dict():",
            f'    """{v.title()} {package} returns a dictionary."""',
            f"    assert isinstance({v}.{v}_{package}_0({{'id': 1}}), dict)",
            "",
        ]
    return "\n".join(lines) + "\n"


def make_repo_files(seed: int = 13, changed: int = 0) -> dict[str, str]:
    """500 files: 20 packages of 20 code files, and 100 test files. `changed` modules get a new revision."""
    rng = random.Random(seed)
    files: dict[str, str] = {}
    modules: list[str] = []
    for package in PACKAGES:
        files[f"app/{package}/__init__.py"] = f'"""The {package} module."""\n'
        for verb in VERBS:
            path = f"app/{package}/{verb}.py"
            files[path] = _module(package, verb, rng, 1)
            modules.append(path)
        for t in range(TEST_FILES_PER_PACKAGE):
            verbs = VERBS[t * 3 : t * 3 + 3]
            files[f"tests/{package}/test_{package}_{t}.py"] = _test_file(package, verbs)
    change_rng = random.Random(seed + 1)
    for path in change_rng.sample(modules, changed):
        package, verb = path.split("/")[1], path.rsplit("/", 1)[1].removesuffix(".py")
        files[path] = _module(package, verb, random.Random(path), 2)
    return files


def tarball(files: dict[str, str], prefix: str = "acme-big-0000000") -> bytes:
    """The files as GitHub's tarball of one commit."""
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w:gz") as archive:
        folder = tarfile.TarInfo(prefix)
        folder.type = tarfile.DIRTYPE
        archive.addfile(folder)
        for path, text in sorted(files.items()):
            data = text.encode("utf-8")
            info = tarfile.TarInfo(f"{prefix}/{path}")
            info.size = len(data)
            archive.addfile(info, io.BytesIO(data))
    return out.getvalue()


def make_requirements(count: int = 30, seed: int = 13) -> list[str]:
    """Requirement statements about the synthetic repository's packages."""
    rng = random.Random(seed)
    return [
        f"The admin shall be able to {rng.choice(VERBS)} {rng.choice(PACKAGES)} records."
        for _ in range(count)
    ]


def sha(text: str) -> str:
    return hashlib.sha1(text.encode()).hexdigest()
