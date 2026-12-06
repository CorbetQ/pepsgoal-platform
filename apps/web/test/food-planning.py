from playwright.sync_api import sync_playwright, expect
import uuid, urllib.request, urllib.parse, json, datetime, os

api_url = os.environ.get("API_URL", "http://127.0.0.1:3213")
web_url = os.environ.get("FOOD_WEB_URL", "http://localhost:3000/food/")
if any(
    urllib.parse.urlparse(u).hostname not in ("127.0.0.1", "localhost")
    for u in (api_url, web_url)
):
    raise SystemExit("Utiliser uniquement une plateforme de test locale.")
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def request(route, data=None, token=None):
    hdr = {"Content-Type": "application/json"}
    if token:
        hdr["Authorization"] = "Bearer " + token
    return json.load(
        opener.open(
            urllib.request.Request(
                api_url + route,
                headers=hdr,
                data=None if data is None else json.dumps(data).encode(),
            )
        )
    )


user, pw = "food" + uuid.uuid4().hex[:8], uuid.uuid4().hex
token = request(
    "/v1/auth/register",
    dict(username=user, password=pw, displayName="Foyer test", acceptTerms=True),
)["accessToken"]
h = (
    "/v1/food/households/"
    + request("/v1/food/households", token=token)["items"][0]["id"]
)


def act(action):
    v = request(h, token=token)["version"]
    return request(
        h + "/mutations", dict(opId=str(uuid.uuid4()), version=v, action=action), token
    )["book"]


b = act(
    dict(
        type="purchase",
        line=dict(
            name="Riz",
            unit="g",
            quantity=500000,
            price=200,
            gtin=None,
            store="Marché",
            location="Placard",
            expiry="inconnue",
            date=None,
        ),
    )
)
act(
    dict(
        type="recipe",
        recipe=dict(
            name="Riz vapeur",
            servings=2,
            minutes=12,
            steps=["Cuire"],
            ingredients=[
                dict(product=b["products"][0]["id"], unit="g", quantity=200000)
            ],
        ),
    )
)
act(dict(type="item", item=dict(name="Riz", unit="g", quantity=500000, list="Courses")))
from zoneinfo import ZoneInfo

day = datetime.datetime.now(ZoneInfo("Europe/Paris")).date().isoformat()
with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=os.environ.get("CHROMIUM_BIN", "/usr/bin/chromium"),
        args=["--no-sandbox"],
    )
    page = browser.new_page(viewport={"width": 390, "height": 844})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(web_url)
    page.wait_for_timeout(600)
    page.get_by_label("Identifiant PepsGoal").fill(user)
    page.get_by_label("Mot de passe").fill(pw)
    page.get_by_role("button", name="Se connecter").click()
    page.get_by_role("button", name="Recettes", exact=True).click()
    page.get_by_text("Préparer plusieurs repas", exact=True).click()
    f = page.locator("form#preview")
    f.locator("select[name=slot]").select_option("midi")
    f.get_by_label("Nombre de jours").fill("1")
    f.get_by_role("button").click()
    proposal = page.locator("#proposals details")
    proposal.locator("summary").click()
    proposal.get_by_label("Repas à emporter").check()
    proposal.get_by_label("Préparation groupée le").fill(day)
    proposal.get_by_role("button").click()
    page.get_by_text("Préparation groupée", exact=True).click()
    page.get_by_role("button", name="Voir les ingrédients").click()
    expect(page.locator("#batchResult")).to_contain_text("200 g")
    page.get_by_role("button", name="Courses", exact=True).click()
    page.get_by_text("Comparer les magasins", exact=True).click()
    c = page.locator("form#compare")
    c.get_by_label("Déplacement vers Marché").fill("1,50")
    c.get_by_role("button").click()
    expect(page.locator("#prices")).to_contain_text("avec déplacement 3,50")
    assert not errors, errors
    print(
        "Chromium mobile · proposition du midi, repas à emporter, préparation de 200 g et panier avec trajet de 3,50 € validés."
    )
    browser.close()
