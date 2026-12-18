(() => {
  const $ = id => document.getElementById(id);
  const config = window.MEALBOARD_CONFIG || {};
  let supabase = null, user = null, page = "dashboard", authMode = "login";
  let recipes = [], plan = [], shopping = [], pantry = [], favourites = [], budgetEntries = [], leftovers = [], household = null, householdMembers = [], householdMeals = [];
  let itemMode = "shopping", cookingTimerInterval = null, cookingTimerTimeout = null;
  const today = new Date(); today.setHours(0,0,0,0);
  const dateISO = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const startWeek = () => { const d=new Date(today); d.setDate(d.getDate()-((d.getDay()+6)%7)); return d; };
  const weekStart = dateISO(startWeek());
  const say = (msg, error=false) => { $("notice").textContent=msg; $("notice").classList.remove("hidden","error"); if(error)$("notice").classList.add("error"); window.scrollTo({top:0,behavior:"smooth"}); };
  const clearNotice = () => $("notice").classList.add("hidden");
  const db = () => supabase;

  async function init() {
    if (!config.supabaseUrl || config.supabaseUrl.includes("PASTE_") || !config.supabaseAnonKey || config.supabaseAnonKey.includes("PASTE_")) {
      $("authMessage").textContent = "First add your Supabase URL and publishable key in config.js.";
      $("authSubmit").disabled = true; return;
    }
    if (!window.supabase?.createClient) { $("authMessage").textContent="Could not load the Supabase library. Check your internet connection."; return; }
    supabase = window.supabase.createClient(
      window.MEALBOARD_CONFIG.supabaseUrl,
      window.MEALBOARD_CONFIG.supabaseAnonKey
    );
    const {data:{session}} = await db().auth.getSession();
    if (session) { user=session.user; await enterApp(); }
    db().auth.onAuthStateChange(async (event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        showPasswordRecovery();
        return;
      }

      if (session && !user) {
        user = session.user;
        await enterApp();
      }

      if (!session) {
        user = null;
        $("appView").classList.add("hidden");
        $("authView").classList.remove("hidden");
      }
    });
  }

  $("toggleAuth").addEventListener("click", () => {
    authMode = authMode === "login" ? "signup" : "login";
    $("authSubmit").textContent = authMode === "login" ? "Log in" : "Create account";
    $("toggleAuth").textContent = authMode === "login" ? "New here? Create an account" : "Already have an account? Log in";
    $("password").autocomplete = authMode === "login" ? "current-password" : "new-password";
    $("authMessage").textContent = "";
  });
// MEALBOARD PASSWORD RESET BUTTON
const forgotBtn = document.createElement("button");
forgotBtn.type = "button";
forgotBtn.className = "secondary";
forgotBtn.textContent = "Forgot password?";
forgotBtn.style.marginTop = "12px";

$("authForm").after(forgotBtn);

forgotBtn.addEventListener("click", async () => {
  const email = $("email").value.trim();

  if (!email) {
    $("authMessage").textContent = "Enter your email address first.";
    return;
  }

  forgotBtn.disabled = true;
  $("authMessage").textContent = "Sending password reset email...";

  const { error } = await db().auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin + window.location.pathname
  });

  forgotBtn.disabled = false;

  $("authMessage").textContent = error
    ? error.message
    : "If an account exists for that email, a password reset link has been sent. Check your inbox and spam folder.";
});
  $("authForm").addEventListener("submit", async e => {
    e.preventDefault(); $("authSubmit").disabled=true; $("authMessage").textContent="Connecting…";
    const email=$("email").value.trim(), password=$("password").value;
    const result = authMode === "login" ? await db().auth.signInWithPassword({email,password}) : await db().auth.signUp({email,password});
    $("authSubmit").disabled=false;
    if (result.error) $("authMessage").textContent=result.error.message;
    else if (authMode==="signup" && !result.data.session) $("authMessage").textContent="Account created. Check your email to confirm it, then log in.";
    else if (result.data.user) { user=result.data.user; await enterApp(); }
  });

    if ($("logoutBtn")) {
  $("logoutBtn").addEventListener("click", async () => {
    await db().auth.signOut();
    user = null;
    $("appView").classList.add("hidden");
    $("authView").classList.remove("hidden");
  });
}
  if ($("refreshBtn")) {
  $("refreshBtn").addEventListener("click", loadAll);
}
  // Handle navigation buttons in both the sidebar menu and the Plus promo.
  document.addEventListener("click", e=>{
    const b=e.target.closest("[data-page]");
    if(b && $("appView").contains(b)) showPage(b.dataset.page);
  });
  document.querySelectorAll("[data-close]").forEach(b=>b.addEventListener("click",()=>$(b.dataset.close).close()));
  $("recipeForm").addEventListener("submit", saveRecipe);
  $("itemForm").addEventListener("submit", saveItem);

  async function enterApp() {
    $("authView").classList.add("hidden"); $("appView").classList.remove("hidden");
    $("userEmail").textContent=user.email || "MealBoard member";
    $("dateLabel").textContent=new Intl.DateTimeFormat("en-GB",{weekday:"long",day:"numeric",month:"long"}).format(new Date()).toUpperCase();
    installUpgradeNavigation(); installThemeControl(); await loadAll(); showPage("dashboard");
  }

  async function loadAll() {
    clearNotice();
    const tables = ["recipes","meal_entries","shopping_items","pantry_items","favourites"];
    const results = await Promise.all(tables.map(t=>db().from(t).select("*").eq("user_id",user.id)));
    const failed=results.find(r=>r.error);
    if(failed){say(failed.error.message+" — check that your Supabase security policies are installed.",true);return;}
    [recipes,plan,shopping,pantry,favourites]=results.map(r=>r.data||[]);
    // New modules are optional until the included SQL upgrade has been run.
    const budgetResult = await db().from("budget_entries").select("*").eq("user_id",user.id).order("spent_on",{ascending:false});
    budgetEntries = budgetResult.error ? [] : (budgetResult.data||[]);
    const leftoversResult = await db().from("leftover_items").select("*").eq("user_id",user.id).order("created_at",{ascending:false});
    leftovers = leftoversResult.error ? [] : (leftoversResult.data||[]);
    await loadHousehold();
    showPage(page);
  }

 function showPage(name) {
  page = name;
  clearNotice();

  document.querySelectorAll(".nav-item[data-page]").forEach(b => {
    b.classList.toggle("active", b.dataset.page === name);
  });

  const titles = {
    dashboard: "Overview",
    planner: "Meal planner",
    recipes: "Recipes",
    shopping: "Shopping list",
    pantry: "Pantry",
    premium: "MealBoard Plus",
    discover: "Discover recipes",
    budget: "Food budget",
    insights: "Your insights",
    household: "Household",
    leftovers: "Leftovers",
    settings: "Settings"
  };

  $("pageTitle").textContent = titles[name] || "Overview";

  const pages = {
    dashboard: renderDashboard,
    planner: renderPlanner,
    recipes: renderRecipes,
    shopping: renderShopping,
    pantry: renderPantry,
    premium: renderPremium,
    discover: renderDiscover,
    budget: renderBudget,
    insights: renderInsights,
    household: renderHousehold,
    leftovers: renderLeftovers,
    settings: renderSettings
  };

  (pages[name] || renderDashboard)();
}  {
    page=name; clearNotice();
    document.querySelectorAll(".nav-item[data-page]").forEach(b=>b.classList.toggle("active",b.dataset.page===name));
    const titles={dashboard:"Overview",planner:"Meal planner",recipes:"Recipes",shopping:"Shopping list",pantry:"Pantry",premium:"MealBoard Plus",discover:"Discover recipes",budget:"Food budget",insights:"Your insights",household:"Household",leftovers:"Leftovers"};
    $("pageTitle").textContent=titles[name]||"Overview";
    ({dashboard:renderDashboard,planner:renderPlanner,recipes:renderRecipes,shopping:renderShopping,pantry:renderPantry,premium:renderPremium,discover:renderDiscover,budget:renderBudget,insights:renderInsights,household:renderHousehold,leftovers:renderLeftovers}[name]||renderDashboard)();
  }

  const recipeById=id=>recipes.find(r=>r.id===id);

  function renderPremium() {
    $("pageContent").innerHTML=`
      <div class="hero">
        <p class="eyebrow">✦ THE NEXT LEVEL OF MEALBOARD</p>
        <h3>Make your kitchen work even smarter.</h3>
        <p>MealBoard Plus is a preview of extra tools we're planning for people who want more from their meal planning.</p>
        <button class="primary" data-action="premium-preview">Explore the Plus preview →</button>
      </div>
      <div class="section-head"><div><h3>What could be included?</h3><p class="muted">A look at the features planned for MealBoard Plus.</p></div><span class="tag">COMING SOON</span></div>
      <div class="grid">
        <article class="recipe-card"><div class="recipe-top"><span class="tag">✦ SMART PLANNING</span></div><h4>Smarter meal suggestions</h4><p>Get meal ideas based on your saved recipes, plans and ingredients you already have.</p></article>
        <article class="recipe-card"><div class="recipe-top"><span class="tag">♡ COLLECTIONS</span></div><h4>Recipe collections</h4><p>Organise recipes into more collections for occasions, favourites and family meals.</p></article>
        <article class="recipe-card"><div class="recipe-top"><span class="tag">✓ SHOPPING</span></div><h4>More shopping tools</h4><p>Plan multiple shopping lists and keep different shops or occasions organised.</p></article>
        <article class="recipe-card"><div class="recipe-top"><span class="tag">◐ PERSONALISE</span></div><h4>Custom themes</h4><p>Choose different looks and personalise your MealBoard workspace.</p></article>
        <article class="recipe-card"><div class="recipe-top"><span class="tag">⌂ FAMILY</span></div><h4>Family planning</h4><p>Make it easier to organise meals and shopping for a household.</p></article>
        <article class="recipe-card"><div class="recipe-top"><span class="tag">✧ INSIGHTS</span></div><h4>Helpful meal insights</h4><p>See useful summaries of your meal plans and recipe choices.</p></article>
      </div>
      <div class="panel" style="margin-top:22px;padding:22px">
        <p class="eyebrow">EARLY PREVIEW</p><h3 style="margin:6px 0">MealBoard Plus</h3>
        <p class="muted">Proposed price: <strong>£3.99/month</strong>. This is a concept only; subscriptions, payments and paid feature access are not connected.</p>
        <button class="small-btn" data-action="premium-preview">Got it</button>
      </div>`;
    wirePageActions();
  }

  
function renderDashboard() {
  const start = startWeek();
  const end = new Date(start);
  end.setDate(end.getDate() + 6);

  const count = plan.filter(
    p => p.meal_date >= dateISO(start) &&
         p.meal_date <= dateISO(end)
  ).length;

  const remaining = shopping.filter(x => !x.checked).length;
  const completed = shopping.filter(x => x.checked).length;

  const today = new Date();
  const greeting = today.getHours() < 12
    ? "Good morning"
    : today.getHours() < 18
      ? "Good afternoon"
      : "Good evening";

  $("pageContent").innerHTML = `
    <div class="dashboard-welcome">
      <div>
        <p class="eyebrow">✦ YOUR KITCHEN HQ</p>
        <h2>${greeting}!</h2>
        <p>Your kitchen is organised. Let's make this week delicious.</p>
        <button class="primary" data-go="planner">
          Plan my week →
        </button>
      </div>
      <div class="dashboard-welcome-icon">✦</div>
    </div>

    <div class="section-head">
      <div>
        <h3>Your overview</h3>
        <p class="muted">Here's how your kitchen is doing.</p>
      </div>
    </div>

    <div class="stats dashboard-stats">
      <div class="stat-card">
        <span>♡ Saved recipes</span>
        <strong>${recipes.length}</strong>
        <small>Your recipe collection</small>
      </div>

      <div class="stat-card">
        <span>▦ Meals planned</span>
        <strong>${count}</strong>
        <small>This week</small>
      </div>

      <div class="stat-card">
        <span>🛒 Shopping left</span>
        <strong>${remaining}</strong>
        <small>${completed} items completed</small>
      </div>
    </div>

    <div class="section-head">
      <div>
        <h3>Quick actions</h3>
        <p class="muted">Jump straight into your kitchen tools.</p>
      </div>
    </div>

    <div class="dashboard-actions">
      <button class="dashboard-action" data-go="recipes">
        <span>♡</span>
        <strong>Recipes</strong>
        <small>Explore your collection</small>
      </button>

      <button class="dashboard-action" data-go="planner">
        <span>▦</span>
        <strong>Meal planner</strong>
        <small>Organise your week</small>
      </button>

      <button class="dashboard-action" data-go="shopping">
        <span>🛒</span>
        <strong>Shopping list</strong>
        <small>Check your essentials</small>
      </button>

      <button class="dashboard-action" data-go="pantry">
        <span>⌂</span>
        <strong>My pantry</strong>
        <small>Check your ingredients</small>
      </button>
    </div>

    <div class="section-head">
      <div>
        <h3>Recently added recipes</h3>
        <p class="muted">Your latest kitchen inspiration.</p>
      </div>
      <button class="small-btn" data-go="recipes">View all →</button>
    </div>

    <div class="grid">
      ${
        recipes.slice(0, 3).map(recipeCard).join("") ||
        `<div class="empty">
          <h3>Your recipe space is ready</h3>
          <p>Add your first recipe to get started.</p>
          <button class="primary" data-action="add-recipe">
            Add a recipe
          </button>
        </div>`
      }
    </div>
  `;

  wirePageActions();
}


  function recipeCard(r) {
    return `<article class="recipe-card"><div class="recipe-top"><span class="tag">${esc(r.category||"Recipe")}</span><span class="muted">◈</span></div><h4>${esc(r.name)}</h4><p>${esc(r.description||"A recipe in your collection.")}</p><p>◷ ${(Number(r.prep_minutes)||0)+(Number(r.cook_minutes)||0)} min · ${r.servings||1} servings</p><div class="card-actions"><button class="small-btn" data-action="view-recipe" data-id="${r.id}">View</button><button class="small-btn" data-action="edit-recipe" data-id="${r.id}">Edit</button><button class="small-btn" data-action="favourite" data-id="${r.id}">${favourites.some(f=>f.recipe_id===r.id)?"★ Saved":"☆ Save"}</button><button class="small-btn" data-action="add-to-shopping" data-id="${r.id}">Add ingredients</button></div></article>`;
  }

  function renderRecipes() {
    $("pageContent").innerHTML=`<div class="section-head"><div><h3>Your recipe library</h3><p class="muted">Keep the meals you love in one place.</p></div><button class="primary" data-action="add-recipe">＋ Add recipe</button></div><div class="toolbar"><input id="recipeSearch" placeholder="Search your recipes…"><select id="categoryFilter"><option value="">All categories</option>${["Breakfast","Lunch","Dinner","Snack","Dessert","Other"].map(x=>`<option>${x}</option>`).join("")}</select></div><div class="grid" id="recipeGrid" style="margin-top:16px">${recipes.map(recipeCard).join("")||`<div class="empty"><h3>No recipes yet</h3><p>Add your own first recipe.</p></div>`}</div>`;
    $("recipeSearch").addEventListener("input",filterRecipes);$("categoryFilter").addEventListener("change",filterRecipes);wirePageActions();
  }

  function filterRecipes(){
    const q=$("recipeSearch").value.toLowerCase(),c=$("categoryFilter").value;
    const arr=recipes.filter(r=>(r.name+" "+(r.description||"")).toLowerCase().includes(q)&&(!c||r.category===c));
    $("recipeGrid").innerHTML=arr.map(recipeCard).join("")||`<div class="empty">No matching recipes.</div>`;
    wirePageActions();
  }

  function renderPlanner(){
    const start=startWeek(), days=Array.from({length:7},(_,i)=>{const d=new Date(start);d.setDate(d.getDate()+i);return d;});
    $("pageContent").innerHTML=`<div class="section-head"><div><h3>Your weekly menu</h3><p class="muted">Monday to Sunday · Drag a recipe onto a meal slot, or use the buttons.</p></div><button class="small-btn" data-action="suggest-week">✦ Suggest my week</button></div><div class="recipe-tray"><strong>Drag a recipe</strong>${recipes.slice(0,12).map(r=>`<button class="recipe-chip" draggable="true" data-drag-recipe="${r.id}">${esc(r.name)}</button>`).join("")||'<span class="muted">Add recipes to start planning.</span>'}</div><div class="planner-grid">${days.map(d=>{const iso=dateISO(d), entries=plan.filter(p=>p.meal_date===iso);return `<div class="day-column"><h4>${d.toLocaleDateString("en-GB",{weekday:"short",day:"numeric"})}</h4>${["Breakfast","Lunch","Dinner"].map(type=>{const e=entries.find(x=>x.meal_type===type),r=e&&recipeById(e.recipe_id);return `<div class="meal-slot drop-slot" data-drop-date="${iso}" data-drop-type="${type}"><b>${type}</b><span>${r?esc(r.name):"Not planned"}</span>${e?`<button class="small-btn danger" data-action="remove-meal" data-id="${e.id}">Remove</button>`:`<button class="small-btn" data-action="plan-meal" data-date="${iso}" data-type="${type}">＋ Add meal</button>`}</div>`}).join("")}</div>`}).join("")}</div>`;
    wirePageActions();
    document.querySelectorAll("[data-drag-recipe]").forEach(el=>el.addEventListener("dragstart",e=>e.dataTransfer.setData("text/plain",el.dataset.dragRecipe)));
    document.querySelectorAll("[data-drop-date]").forEach(el=>{
      el.addEventListener("dragover",e=>{e.preventDefault();el.classList.add("drop-hover");});
      el.addEventListener("dragleave",()=>el.classList.remove("drop-hover"));
      el.addEventListener("drop",e=>{e.preventDefault();el.classList.remove("drop-hover");const id=e.dataTransfer.getData("text/plain");if(id)savePlannedMeal(el.dataset.dropDate,el.dataset.dropType,id);});
    });
  }

  function shoppingCategory(name) {
    const n = String(name || "").toLowerCase();
    if (/apple|banana|berry|berries|orange|lemon|lime|tomato|potato|onion|garlic|carrot|pepper|lettuce|spinach|broccoli|cucumber|mushroom|fruit|vegetable|salad/.test(n)) return "Fruit & vegetables";
    if (/milk|cheese|butter|cream|yogurt|yoghurt|egg/.test(n)) return "Dairy & eggs";
    if (/chicken|beef|pork|lamb|turkey|fish|salmon|tuna|prawn|sausage|bacon|mince/.test(n)) return "Meat & fish";
    if (/bread|roll|bagel|wrap|pitta|pita|croissant/.test(n)) return "Bakery";
    if (/frozen|ice cream/.test(n)) return "Frozen";
    if (/pasta|rice|flour|sugar|oil|tin|canned|beans|lentil|stock|spice|sauce|cereal|oat/.test(n)) return "Cupboard";
    return "Other";
  }

  function renderShopping(){
    const groups = {};
    shopping.forEach(x => {
      const category = shoppingCategory(x.name);
      (groups[category] ||= []).push(x);
    });
    const order = ["Fruit & vegetables","Dairy & eggs","Meat & fish","Bakery","Frozen","Cupboard","Other"];
    const grouped = order.filter(c => groups[c]?.length).map(c =>
      `<section class="shopping-category"><h4>${esc(c)}</h4>${groups[c].map(x=>`<div class="list-row"><input type="checkbox" data-action="toggle-shopping" data-id="${x.id}" ${x.checked?"checked":""}><span class="item-name ${x.checked?"checked":""}">${esc(x.name)}</span><span class="qty">${esc(x.quantity||"")}</span><button class="small-btn danger" data-action="delete-shopping" data-id="${x.id}">×</button></div>`).join("")}</section>`
    ).join("");
        $("pageContent").innerHTML=`<div class="section-head"><div><h3>Shopping list</h3><p class="muted">Tick things off as you shop.</p></div><div class="card-actions"><button class="small-btn" data-action="generate-week-shopping">Generate from this week's meals</button><button class="primary" data-action="add-shopping">＋ Add item</button></div></div><div class="panel"><div class="toolbar"><span class="muted">${shopping.filter(x=>!x.checked).length} items remaining</span><button class="small-btn" data-action="clear-checked">Clear completed</button></div>${grouped||`<div class="empty" style="margin-top:15px"><h3>Your list is clear</h3><p>Add items manually or generate a list from this week's meals.</p></div>`}</div>`;
    wirePageActions();
  }

  function renderPantry(){
    const soon=pantry.filter(x=>x.expires_on && x.expires_on<=dateISO(new Date(Date.now()+7*86400000)));
    $("pageContent").innerHTML=`<div class="section-head"><div><h3>Your pantry</h3><p class="muted">Track ingredients and keep an eye on expiry dates.</p></div><button class="primary" data-action="add-pantry">＋ Add ingredient</button></div>${soon.length?`<div class="notice expiry-notice">${soon.length} item(s) expire within the next 7 days. Consider using them soon.</div>`:""}<div class="panel">${pantry.map(x=>{const expired=x.expires_on && x.expires_on<dateISO(today), near=x.expires_on && x.expires_on>=dateISO(today) && x.expires_on<=dateISO(new Date(Date.now()+7*86400000));return `<div class="list-row"><div class="pantry-name"><span class="item-name">${esc(x.name)}</span><small>${esc(x.quantity||"")}</small></div><span class="expiry-label ${expired?"expired":near?"expiring":""}">${x.expires_on?`${expired?"Expired":"Expires"}: ${esc(x.expires_on)}`:"No expiry date"}</span><button class="small-btn" data-action="edit-expiry" data-id="${x.id}">Expiry</button><button class="small-btn danger" data-action="delete-pantry" data-id="${x.id}">Remove</button></div>`}).join("")||`<div class="empty"><h3>Nothing in your pantry yet</h3><p>Add ingredients you already have at home.</p></div>`}</div>`;
    wirePageActions();
  }

  function wirePageActions(){
    $("pageContent").querySelectorAll("[data-go]").forEach(b=>b.addEventListener("click",()=>showPage(b.dataset.go)));
    $("pageContent").querySelectorAll("[data-action]").forEach(el=>{
      const act=el.dataset.action;
      if(act==="toggle-shopping")el.addEventListener("change",()=>updateShopping(el.dataset.id,{checked:el.checked}));
      else el.addEventListener("click",()=>handleAction(act,el.dataset));
    });
  }

  async function handleAction(action,d){
    if(action==="add-recipe")openRecipe();
    if(action==="edit-recipe")openRecipe(recipeById(d.id));
    if(action==="favourite")toggleFavourite(d.id);
    if(action==="add-to-shopping")addIngredients(d.id);
    if(action==="generate-week-shopping")generateWeeklyShopping();
    if(action==="add-shopping")openItem("shopping");
    if(action==="add-pantry")openItem("pantry");
    if(action==="delete-shopping")removeRow("shopping_items",d.id);
    if(action==="delete-pantry")removeRow("pantry_items",d.id);
    if(action==="clear-checked"){for(const x of shopping.filter(x=>x.checked))await removeRow("shopping_items",x.id);}
    if(action==="plan-meal")chooseRecipe(d.date,d.type);
    if(action==="remove-meal")removeRow("meal_entries",d.id);
    if(action==="premium-preview")say("MealBoard Plus is currently a preview. Secure subscriptions, payments and premium access have not been connected yet.");
        if(action==="toggle-premium-test"){
      const key=`mealboard-plus-test-${user.id}`;
      const enabled=localStorage.getItem(key)==="true";

      localStorage.setItem(key,String(!enabled));

      say(!enabled
        ? "MealBoard Plus test enabled!"
        : "MealBoard Plus test disabled!"
      );

      showPage("premium");
      return;
    }
    if(action==="view-recipe")viewRecipe(d.id);
    if(action==="save-recipe-details")saveRecipeDetails(d.id);
    if(action==="start-cooking-timer")startCookingTimer();
    if(action==="add-discover")addDiscoverRecipe(Number(d.index));
    if(action==="suggest-week")suggestWeek();
    if(action==="edit-expiry")editExpiry(d.id);
    if(action==="add-budget")addBudgetEntry();
    if(action==="delete-budget")deleteBudgetEntry(d.id);
    if(action==="set-budget")setWeeklyBudget();
    if(action==="create-household")createHousehold();
    if(action==="join-household")joinHousehold();
    if(action==="add-household-meal")addHouseholdMeal();
    if(action==="start-cooking")openCookingMode(d.id);
    if(action==="add-leftover")addLeftover();
    if(action==="delete-leftover")deleteLeftover(d.id);
    if(action==="leftover-to-pantry")moveLeftoverToPantry(d.id);
    if(action==="weekly-report")downloadWeeklyReport();
  }
    function openRecipe(r=null){
    $("recipeDialogTitle").textContent=r?"Edit recipe":"Add a recipe";$("recipeId").value=r?.id||"";
    $("recipeName").value=r?.name||"";$("recipeCategory").value=r?.category||"Dinner";$("recipeServings").value=r?.servings||2;
    $("prepMinutes").value=r?.prep_minutes||10;$("cookMinutes").value=r?.cook_minutes||15;
    $("recipeIngredients").value=(r?.ingredients||[]).join("\n");$("recipeInstructions").value=(r?.instructions||[]).join("\n");$("recipeDescription").value=r?.description||"";
    $("recipeDialog").showModal();
  }

  async function saveRecipe(e){
    e.preventDefault();const id=$("recipeId").value;
    const row={user_id:user.id,name:$("recipeName").value.trim(),category:$("recipeCategory").value,servings:Number($("recipeServings").value),prep_minutes:Number($("prepMinutes").value),cook_minutes:Number($("cookMinutes").value),ingredients:$("recipeIngredients").value.split("\n").map(x=>x.trim()).filter(Boolean),instructions:$("recipeInstructions").value.split("\n").map(x=>x.trim()).filter(Boolean),description:$("recipeDescription").value.trim()};
    const q=id?db().from("recipes").update(row).eq("id",id).eq("user_id",user.id):db().from("recipes").insert(row);
    const {error}=await q;if(error){say(error.message,true);return;} $("recipeDialog").close();await loadAll();say("Recipe saved.");
  }

  function openItem(mode){
    itemMode=mode;$("itemEyebrow").textContent=mode==="shopping"?"SHOPPING LIST":"PANTRY";$("itemTitle").textContent=mode==="shopping"?"Add a shopping item":"Add a pantry ingredient";$("itemName").value="";$("itemQuantity").value="";
    let expiry=$("pantryExpiryInput"); if(!expiry){const label=document.createElement("label");label.id="pantryExpiryWrap";label.innerHTML='Expiry date <input id="pantryExpiryInput" type="date">';$("itemForm").insertBefore(label,$("itemForm").querySelector(".modal-actions"));expiry=$("pantryExpiryInput");}
    $("pantryExpiryWrap").classList.toggle("hidden",mode!=="pantry");if(expiry)expiry.value="";$("itemDialog").showModal();
  }

  async function saveItem(e){
    e.preventDefault();const table=itemMode==="shopping"?"shopping_items":"pantry_items";
    const row={user_id:user.id,name:$("itemName").value.trim(),quantity:$("itemQuantity").value.trim()};
    if(itemMode==="shopping")row.list_id=await getShoppingListId();
    else if($("pantryExpiryInput")?.value)row.expires_on=$("pantryExpiryInput").value;
    const {error}=await db().from(table).insert(row);
    if(error){say(error.message,true);return;}
    $("itemDialog").close();await loadAll();
  }

  async function getShoppingListId(){
    let {data,error}=await db().from("shopping_lists").select("id").eq("user_id",user.id).limit(1).maybeSingle();
    if(error)throw error;
    if(data)return data.id;
    const res=await db().from("shopping_lists").insert({user_id:user.id,name:"My Shopping List"}).select("id").single();
    if(res.error)throw res.error;
    return res.data.id;
  }

  async function addIngredients(id){
    const r=recipeById(id);if(!r)return;
    try{
      const list_id=await getShoppingListId();
      const rows=(r.ingredients||[]).map(name=>({user_id:user.id,list_id,name,quantity:"",checked:false}));
      if(!rows.length){say("This recipe has no ingredients listed yet.");return;}
      const {error}=await db().from("shopping_items").insert(rows);
      if(error)throw error;
      await loadAll();say("Recipe ingredients added to your shopping list.");
    }catch(e){say(e.message,true);}
  }

  function splitIngredient(line) {
    const raw = String(line || "").trim();
    // Keep common recipe quantities (e.g. "200g pasta", "1 tin tomatoes") separate from the ingredient name.
    const match = raw.match(/^((?:about\s+)?\d+(?:[.,]\d+)?\s*(?:g|kg|ml|l|oz|lb|tsp|tbsp|teaspoons?|tablespoons?|cups?|cloves?|cans?|tins?|packs?|packets?|slices?|pieces?)?(?:\s+(?:of|large|small|medium))?)\s+(.+)$/i);
    if (match) return { quantity: match[1].trim(), name: match[2].trim() };
    return { quantity: "", name: raw };
  }

  function normaliseIngredient(name) {
    return String(name || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  }

  async function generateWeeklyShopping() {
    try {
      const start = startWeek(), end = new Date(start);
      end.setDate(end.getDate() + 6);
      const weekMeals = plan.filter(p => p.meal_date >= dateISO(start) && p.meal_date <= dateISO(end));
      if (!weekMeals.length) {
        say("Plan some meals for this week first, then generate your shopping list.");
        return;
      }

      const combined = new Map();
      weekMeals.forEach(meal => {
        const recipe = recipeById(meal.recipe_id);
        (recipe?.ingredients || []).forEach(line => {
          const item = splitIngredient(line);
          if (!item.name) return;
          const key = normaliseIngredient(item.name);
          if (!combined.has(key)) combined.set(key, { name: item.name, quantities: [] });
          if (item.quantity) combined.get(key).quantities.push(item.quantity);
        });
      });

      const pantryNames = new Set(pantry.map(x => normaliseIngredient(x.name)));
      const listId = await getShoppingListId();
      let added = 0, skipped = 0;

      for (const [key, item] of combined) {
        if (pantryNames.has(key)) { skipped++; continue; }
        const quantity = item.quantities.join(" + ");
        const existing = shopping.find(x => normaliseIngredient(x.name) === key);
        if (existing) {
          // Idempotent: don't append the same recipe quantities every time the generator runs.
          skipped++;
          continue;
        }
        const { error } = await db().from("shopping_items").insert({
          user_id: user.id, list_id: listId, name: item.name, quantity, checked: false
        });
        if (error) throw error;
        added++;
      }

      await loadAll();
      say(`Shopping list generated: ${added} new items added; ${skipped} pantry/already-listed items skipped.`);
    } catch (e) {
      say(e.message || "Could not generate the shopping list.", true);
    }
  }

  async function chooseRecipe(date,type){
    if(!recipes.length){say("Add a recipe first, then you can plan it.");showPage("recipes");return;}
    const choices=recipes.map((r,i)=>`${i+1}. ${r.name}`).join("\n");
    const answer=prompt(`Choose a recipe number for ${type} on ${date}:\n\n${choices}`);
    const index=Number(answer)-1;
    if(!Number.isInteger(index)||!recipes[index])return;
    const {error}=await db().from("meal_entries").insert({user_id:user.id,plan_id:await getPlanId(),recipe_id:recipes[index].id,meal_date:date,meal_type:type});
    if(error)say(error.message,true);else await loadAll();
  }

  async function getPlanId(){
    let {data,error}=await db().from("meal_plans").select("id").eq("user_id",user.id).eq("week_start",weekStart).maybeSingle();
    if(error)throw error;
    if(data)return data.id;
    const res=await db().from("meal_plans").insert({user_id:user.id,week_start:weekStart}).select("id").single();
    if(res.error)throw res.error;
    return res.data.id;
  }

  async function toggleFavourite(id){
    const found=favourites.find(f=>f.recipe_id===id);
    const q=found?db().from("favourites").delete().eq("id",found.id):db().from("favourites").insert({user_id:user.id,recipe_id:id});
    const {error}=await q;
    if(error)say(error.message,true);else await loadAll();
  }

  async function updateShopping(id,patch){
    const {error}=await db().from("shopping_items").update(patch).eq("id",id).eq("user_id",user.id);
    if(error)say(error.message,true);else await loadAll();
  }

  async function removeRow(table,id){
    const {error}=await db().from(table).delete().eq("id",id).eq("user_id",user.id);
    if(error)say(error.message,true);else await loadAll();
  }
    // --- MealBoard upgrade modules (all browser-side and Supabase-backed) ---
  const discoverIdeas = [
    {name:"Tomato & basil pasta",category:"Dinner",description:"A simple tomato pasta with fresh basil.",prep_minutes:10,cook_minutes:15,servings:2,ingredients:["200g pasta","1 tin chopped tomatoes","1 onion","1 garlic clove","Fresh basil"],instructions:["Cook the pasta according to the packet.","Soften the onion and garlic in a pan.","Add tomatoes and simmer for 10 minutes.","Stir through basil and serve with pasta."]},
    {name:"Cheesy jacket potatoes",category:"Lunch",description:"Crispy potatoes with a warm cheesy filling.",prep_minutes:5,cook_minutes:50,servings:2,ingredients:["2 baking potatoes","50g grated cheese","2 tbsp yoghurt","1 spring onion"],instructions:["Bake the potatoes until soft inside.","Cut open carefully and fluff the centres.","Add cheese, yoghurt and sliced spring onion."]},
    {name:"Banana oat pancakes",category:"Breakfast",description:"Easy pancakes made with banana and oats.",prep_minutes:5,cook_minutes:10,servings:2,ingredients:["1 banana","2 eggs","80g oats","A little oil"],instructions:["Mash the banana.","Mix with eggs and oats.","Cook small pancakes in a lightly oiled pan until set on both sides."]},
    {name:"Rainbow rice bowls",category:"Lunch",description:"Colourful rice bowls with crunchy vegetables.",prep_minutes:15,cook_minutes:12,servings:2,ingredients:["150g rice","1 carrot","1 cucumber","1 pepper","2 tbsp yoghurt"],instructions:["Cook the rice.","Chop the vegetables.","Divide rice and vegetables between bowls.","Serve with yoghurt dressing."]},
    {name:"Creamy mushroom toast",category:"Lunch",description:"Warm mushrooms served on toasted bread.",prep_minutes:5,cook_minutes:10,servings:2,ingredients:["200g mushrooms","2 slices bread","2 tbsp cream cheese","1 garlic clove"],instructions:["Toast the bread.","Cook sliced mushrooms with garlic.","Stir through cream cheese and spoon over toast."]},
    {name:"Apple cinnamon porridge",category:"Breakfast",description:"A cosy breakfast with apple and cinnamon.",prep_minutes:3,cook_minutes:7,servings:1,ingredients:["50g oats","250ml milk","1 apple","A pinch of cinnamon"],instructions:["Add oats and milk to a saucepan.","Cook gently until creamy.","Top with chopped apple and cinnamon."]}
  ];

  function installUpgradeNavigation(){
    const nav=$("mainNav");
    const extraPages=[
  ["discover","✧","Discover"],
  ["budget","£","Budget"],
  ["insights","▥","Insights"],
  ["household","⌂","Household"],
  ["leftovers","♧","Leftovers"],
  ["settings","⚙","Settings"]
];
    extraPages.forEach(([pageName,icon,label])=>{if(!nav.querySelector(`[data-page="${pageName}"]`)){const b=document.createElement("button");b.className="nav-item";b.dataset.page=pageName;b.innerHTML=`<span>${icon}</span> ${label}`;nav.appendChild(b);}});
  }

  function installThemeControl(){
    if(!$('themeToggle')){const b=document.createElement('button');b.id='themeToggle';b.className='icon-button';b.type='button';b.title='Toggle dark mode';b.textContent='◐';$('refreshBtn').before(b);b.addEventListener('click',toggleTheme);}
    const saved=localStorage.getItem(`mealboard-theme-${user.id}`)||'light';document.body.classList.toggle('dark-mode',saved==='dark');
  }
  function toggleTheme(){const dark=!document.body.classList.contains('dark-mode');document.body.classList.toggle('dark-mode',dark);localStorage.setItem(`mealboard-theme-${user.id}`,dark?'dark':'light');}

  function viewRecipe(id){
    const r=recipeById(id);if(!r)return;
    let dialog=$('recipeViewDialog');if(!dialog){dialog=document.createElement('dialog');dialog.id='recipeViewDialog';dialog.className='modal';document.body.appendChild(dialog);}
    dialog.innerHTML=`<div class="modal-head"><div><p class="eyebrow">${esc(r.category||'RECIPE')}</p><h3>${esc(r.name)}</h3></div><button class="icon-button" type="button" data-view-close>×</button></div><p class="muted">${esc(r.description||'A recipe in your collection.')}</p><div class="recipe-meta"><span>◷ ${(Number(r.prep_minutes)||0)+(Number(r.cook_minutes)||0)} mins</span><span>♧ ${r.servings||1} servings</span></div><h4>Ingredients</h4><ul>${(r.ingredients||[]).map(x=>`<li>${esc(x)}</li>`).join('')||'<li>No ingredients added yet.</li>'}</ul><h4>Method</h4><ol>${(r.instructions||[]).map(x=>`<li>${esc(x)}</li>`).join('')||'<li>No instructions added yet.</li>'}</ol><div class="recipe-personal"><h4>Your rating & notes</h4><label>Rating <select id="recipeRating"><option value="">Not rated</option>${[1,2,3,4,5].map(n=>`<option value="${n}" ${Number(r.rating)===n?'selected':''}>${'★'.repeat(n)} (${n}/5)</option>`).join('')}</select></label><label>Personal notes <textarea id="recipePersonalNote" rows="3" maxlength="1000" placeholder="What would you change next time?">${esc(r.personal_note||'')}</textarea></label><button class="small-btn" type="button" data-action="save-recipe-details" data-id="${r.id}">Save rating & notes</button></div><div class="modal-actions"><button class="secondary" type="button" data-view-close>Close</button><button class="small-btn" type="button" data-action="start-cooking-timer">⏱ Quick timer</button><button class="primary" type="button" data-start-cooking="${r.id}">▶ Cooking Mode</button><button class="small-btn" type="button" data-view-add="${r.id}">Add ingredients to shopping</button></div>`;
    dialog.querySelectorAll('[data-view-close]').forEach(b=>b.addEventListener('click',()=>dialog.close()));dialog.querySelector('[data-view-add]').addEventListener('click',()=>{dialog.close();addIngredients(r.id);});dialog.querySelector('[data-action="save-recipe-details"]').addEventListener('click',()=>saveRecipeDetails(r.id));dialog.querySelector('[data-action="start-cooking-timer"]').addEventListener('click',startCookingTimer);dialog.querySelector('[data-start-cooking]').addEventListener('click',()=>{dialog.close();openCookingMode(r.id);});dialog.showModal();
  }

  async function saveRecipeDetails(id){
    const rating=$('recipeRating').value;const personal_note=$('recipePersonalNote').value.trim();
    const patch={rating:rating?Number(rating):null,personal_note};
    const {error}=await db().from('recipes').update(patch).eq('id',id).eq('user_id',user.id);
    if(error){say(error.message,true);return;}const r=recipeById(id);if(r)Object.assign(r,patch);say('Recipe rating and notes saved.');
  }
  function startCookingTimer(){
    const minutes=Number(prompt('How many minutes should the timer run for?','10'));
    if(!Number.isFinite(minutes)||minutes<=0||minutes>600){say('Enter a timer between 1 and 600 minutes.',true);return;}
    if(cookingTimerInterval)clearInterval(cookingTimerInterval);if(cookingTimerTimeout)clearTimeout(cookingTimerTimeout);
    const end=Date.now()+minutes*60000;const update=()=>{const left=Math.max(0,end-Date.now());const mm=Math.floor(left/60000),ss=Math.floor((left%60000)/1000);$('notice').textContent=`Cooking timer: ${mm}:${String(ss).padStart(2,'0')} remaining`; $('notice').classList.remove('hidden','error');if(left===0){clearInterval(cookingTimerInterval);cookingTimerInterval=null;$('notice').textContent='⏱ Cooking timer finished!';try{if('vibrate' in navigator)navigator.vibrate(200);}catch(_){}}};
    update();cookingTimerInterval=setInterval(update,1000);cookingTimerTimeout=setTimeout(()=>{if(cookingTimerInterval)clearInterval(cookingTimerInterval);cookingTimerInterval=null;},minutes*60000+1000);
  }


  // Cooking Mode: step-by-step view with ingredient checklist, serving scaling and timer.
  function scaleIngredient(line, factor) {
    const m = String(line || "").match(/^(\d+(?:\.\d+)?)(\s*)(.*)$/);
    if (!m || factor === 1) return line;
    const n = Number(m[1]) * factor;
    const amount = Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
    return `${amount}${m[2]}${m[3]}`;
  }

  function openCookingMode(id) {
    const r = recipeById(id);
    if (!r) return;
    let dlg = $("cookingDialog");
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.id = "cookingDialog";
      dlg.className = "modal cooking-modal";
      document.body.appendChild(dlg);
    }
    let step = 0;
    let servings = Math.max(1, Number(r.servings) || 1);
    const instructions = (r.instructions || []).filter(Boolean);
    const ingredients = (r.ingredients || []).filter(Boolean);
    const render = () => {
      const factor = servings / Math.max(1, Number(r.servings) || 1);
      const current = instructions[step] || "Add instructions to this recipe to use step-by-step Cooking Mode.";
      dlg.innerHTML = `
        <div class="cooking-head">
          <div><p class="eyebrow">MEALBOARD COOKING MODE</p><h2>${esc(r.name)}</h2><p class="muted">Take it one step at a time.</p></div>
          <button class="icon-button" type="button" data-cook-close aria-label="Close">×</button>
        </div>
        <div class="cooking-progress"><span style="width:${instructions.length ? ((step+1)/instructions.length)*100 : 0}%"></span></div>
        <div class="cooking-step-count">${instructions.length ? `STEP ${step+1} OF ${instructions.length}` : "RECIPE SETUP"}</div>
        <div class="cooking-step">${esc(current)}</div>
        <div class="cooking-controls">
          <button class="secondary" type="button" data-step-prev ${step===0?"disabled":""}>← Previous</button>
          <button class="primary" type="button" data-step-next ${!instructions.length?"disabled":""}>${step>=instructions.length-1?"Finish":"Next step →"}</button>
        </div>
        <div class="cooking-columns">
          <section class="panel">
            <div class="section-head"><h3>Ingredients</h3><label class="servings-control">Servings <input id="cookServings" type="number" min="1" max="30" value="${servings}"></label></div>
            <div class="cooking-ingredients">${ingredients.map((x,i)=>`<label class="cook-ingredient"><input type="checkbox"><span>${esc(scaleIngredient(x,factor))}</span></label>`).join("") || '<p class="muted">No ingredients listed.</p>'}</div>
          </section>
          <section class="panel cooking-timer-panel">
            <h3>Cooking timer</h3><p class="muted">Set a timer for this step or recipe.</p>
            <div class="toolbar"><input id="cookTimerMinutes" type="number" min="1" max="600" value="${Math.max(1,Number(r.cook_minutes)||10)}" aria-label="Timer minutes"><button class="primary" type="button" data-cook-timer>Start</button></div>
            <p id="cookTimerDisplay" class="cook-timer-display">Ready when you are</p>
            <p class="small-note">For hot appliances and sharp tools, ask an adult to help and follow the recipe and appliance instructions.</p>
          </section>
        </div>`;
      dlg.querySelector("[data-cook-close]").addEventListener("click",()=>dlg.close());
      dlg.querySelector("[data-step-prev]").addEventListener("click",()=>{step=Math.max(0,step-1);render();});
      dlg.querySelector("[data-step-next]").addEventListener("click",()=>{if(step<instructions.length-1){step++;render();}else{say("Recipe complete — great work!");dlg.close();}});
      dlg.querySelector("#cookServings").addEventListener("input", e => {
    const n = Number(e.target.value);

    if (!Number.isInteger(n) || n < 1 || n > 30) return;

    servings = n;

    const factor = servings / Math.max(1, Number(r.servings) || 1);

    dlg.querySelectorAll(".cook-ingredient span").forEach((span, i) => {
        span.textContent = scaleIngredient(ingredients[i], factor);
    });
});
      dlg.querySelector("[data-cook-timer]").addEventListener("click",()=>{
        const mins=Number(dlg.querySelector("#cookTimerMinutes").value);
        if(!Number.isFinite(mins)||mins<1||mins>600){say("Choose a timer between 1 and 600 minutes.",true);return;}
        if(cookingTimerInterval)clearInterval(cookingTimerInterval);
        if(cookingTimerTimeout)clearTimeout(cookingTimerTimeout);
        const display=dlg.querySelector("#cookTimerDisplay"), end=Date.now()+mins*60000;
        const tick=()=>{const left=Math.max(0,end-Date.now()),m=Math.floor(left/60000),sec=Math.floor(left%60000/1000);if(display)display.textContent=`${m}:${String(sec).padStart(2,"0")} remaining`;if(!left){clearInterval(cookingTimerInterval);cookingTimerInterval=null;if(display)display.textContent="Timer finished!";say("⏱ Cooking timer finished!");}};
        tick();cookingTimerInterval=setInterval(tick,1000);
        cookingTimerTimeout=setTimeout(()=>{if(cookingTimerInterval)clearInterval(cookingTimerInterval);cookingTimerInterval=null;},mins*60000+1100);
      });
    };
    render();
    dlg.showModal();
  }
    // Leftovers use a separate Supabase table so they don't get mixed into ordinary pantry stock.
  function renderLeftovers() {
    const soon = leftovers.filter(x=>x.expires_on && x.expires_on<=dateISO(new Date(Date.now()+2*86400000)));
    $("pageContent").innerHTML = `
      <div class="hero"><p class="eyebrow">USE IT, DON'T LOSE IT</p><h3>Make the most of leftovers.</h3><p>Keep track of saved portions and their use-by dates. Store food safely and follow trusted food-safety guidance.</p><button class="primary" data-action="add-leftover">＋ Add leftovers</button></div>
      ${soon.length?`<div class="notice expiry-notice">${soon.length} leftover item(s) have a date within the next two days. Check them before use.</div>`:""}
      <div class="panel">${leftovers.map(x=>`<div class="list-row"><div class="pantry-name"><span class="item-name">${esc(x.name)}</span><small>${esc(x.quantity||"")}${x.notes?` · ${esc(x.notes)}`:""}</small></div><span class="expiry-label">${x.expires_on?`Use by: ${esc(x.expires_on)}`:"No date set"}</span><button class="small-btn" data-action="leftover-to-pantry" data-id="${x.id}">Move to pantry</button><button class="small-btn danger" data-action="delete-leftover" data-id="${x.id}">Remove</button></div>`).join("") || '<div class="empty"><h3>No leftovers tracked</h3><p>Add saved portions so you can remember to use them.</p></div>'}</div>`;
    wirePageActions();
  }
  async function addLeftover() {
    const name=prompt("What food have you saved?");
    if(!name?.trim())return;
    const quantity=prompt("How much is left? (optional)","1 portion")||"";
    const expires_on=prompt("Use-by date (YYYY-MM-DD), if known:","");
    if(expires_on && !/^\d{4}-\d{2}-\d{2}$/.test(expires_on)){say("Enter the date as YYYY-MM-DD.",true);return;}
    const notes=prompt("Any storage notes? (optional)","")||"";
    const {error}=await db().from("leftover_items").insert({user_id:user.id,name:name.trim(),quantity:quantity.trim(),expires_on:expires_on||null,notes:notes.trim()});
    if(error){say(error.message,true);return;}
    await loadAll();showPage("leftovers");say("Leftovers saved.");
  }
  async function deleteLeftover(id) {
    const {error}=await db().from("leftover_items").delete().eq("id",id).eq("user_id",user.id);
    if(error)say(error.message,true);else{await loadAll();showPage("leftovers");}
  }
  async function moveLeftoverToPantry(id) {
    const item=leftovers.find(x=>String(x.id)===String(id));if(!item)return;
    const {error}=await db().from("pantry_items").insert({user_id:user.id,name:item.name,quantity:item.quantity||"",expires_on:item.expires_on||null});
    if(error){say(error.message,true);return;}
    await deleteLeftover(id);say("Moved to your pantry.");
  }

  function getMealStreak() {
    const days=new Set(plan.map(p=>p.meal_date));
    let cursor=new Date(today), streak=0;
    if(!days.has(dateISO(cursor))){cursor.setDate(cursor.getDate()-1);if(!days.has(dateISO(cursor)))return 0;}
    while(days.has(dateISO(cursor))){streak++;cursor.setDate(cursor.getDate()-1);}
    return streak;
  }
  function downloadWeeklyReport() {
    try {
      const start = startWeek();
      const end = new Date(start);
      end.setDate(end.getDate() + 6);

      const week = plan.filter(p =>
        p.meal_date >= dateISO(start) &&
        p.meal_date <= dateISO(end)
      );

      const lines = [
        "MealBoard Weekly Report",
        `${dateISO(start)} to ${dateISO(end)}`,
        "",
        "PLANNED MEALS",
        ...week.map(p =>
          `${p.meal_date} | ${p.meal_type} | ${recipeById(p.recipe_id)?.name || "Recipe unavailable"}`
        ),
        "",
        `Recipes saved: ${recipes.length}`,
        `Meals planned: ${week.length}`,
        `Shopping items remaining: ${shopping.filter(x => !x.checked).length}`,
        `Pantry items: ${pantry.length}`
      ];

      const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");

      a.href = url;
      a.download = `MealBoard-weekly-report-${dateISO(start)}.txt`;

      document.body.appendChild(a);
      a.click();
      a.remove();

      setTimeout(() => URL.revokeObjectURL(url), 2000);
      say("Weekly report download started!");
    } catch (error) {
      console.error("Weekly report error:", error);
      say("Could not download the weekly report.", true);
    }
  }


  function renderDiscover(){
    const q=(document.getElementById('discoverSearch')?.value||'').toLowerCase();
    const ideas=discoverIdeas.filter(r=>(r.name+' '+r.category+' '+r.ingredients.join(' ')).toLowerCase().includes(q));
    const cards=ideas.map(r=>{
      const i=discoverIdeas.indexOf(r);
      return `<article class="recipe-card"><span class="tag">${esc(r.category)}</span><h4>${esc(r.name)}</h4><p>${esc(r.description)}</p><p>◷ ${r.prep_minutes+r.cook_minutes} mins · ${r.servings} servings</p><button class="small-btn" data-action="add-discover" data-index="${i}">＋ Save recipe</button></article>`;
    }).join('')||'<div class="empty">No matching starter recipes.</div>';
    $('pageContent').innerHTML=`<div class="section-head"><div><h3>Find your next favourite</h3><p class="muted">Starter ideas you can save straight into your own recipe library.</p></div></div><div class="toolbar"><input id="discoverSearch" placeholder="Search meals or ingredients…" value="${esc(q)}"></div><div class="grid discover-grid">${cards}</div>`;
    $('discoverSearch').addEventListener('input',()=>{const v=$('discoverSearch').value;renderDiscover();$('discoverSearch').focus();$('discoverSearch').setSelectionRange(v.length,v.length);});wirePageActions();
  }
  async function addDiscoverRecipe(index){const r=discoverIdeas[index];if(!r)return;const {error}=await db().from('recipes').insert({...r,user_id:user.id});if(error)say(error.message,true);else{await loadAll();say(`${r.name} added to your recipes.`);}}

  async function savePlannedMeal(date,type,recipeId){
    try{
      const existing=plan.find(p=>p.meal_date===date && p.meal_type===type);
      const query=existing
        ? db().from('meal_entries').update({recipe_id:recipeId}).eq('id',existing.id).eq('user_id',user.id)
        : db().from('meal_entries').insert({user_id:user.id,plan_id:await getPlanId(),recipe_id:recipeId,meal_date:date,meal_type:type});
      const {error}=await query;if(error)throw error;await loadAll();say(existing?'Meal updated.':'Meal added to your planner.');
    }catch(e){say(e.message,true);}
  }
  async function suggestWeek(){
    if(!recipes.length){say('Save a few recipes first, then MealBoard can suggest a plan.');showPage('discover');return;}
    const start=startWeek();let added=0;const used=new Set(plan.filter(p=>p.meal_date>=dateISO(start)&&p.meal_date<=dateISO(new Date(start.getTime()+6*86400000))).map(p=>`${p.meal_date}|${p.meal_type}`));
    const pantrySet=new Set(pantry.map(x=>normaliseIngredient(x.name)));
    for(let day=0;day<7;day++){const d=new Date(start);d.setDate(start.getDate()+day);const date=dateISO(d),key=`${date}|Dinner`;if(used.has(key))continue;
      const ranked=recipes.map(r=>({r,score:(r.ingredients||[]).filter(line=>pantrySet.has(normaliseIngredient(splitIngredient(line).name))).length*3+Math.random()})).sort((a,b)=>b.score-a.score);
      const chosen=ranked.find(x=>!plan.some(p=>p.meal_date===date&&p.recipe_id===x.r.id))?.r||ranked[0].r;
      const result=await db().from('meal_entries').insert({user_id:user.id,plan_id:await getPlanId(),recipe_id:chosen.id,meal_date:date,meal_type:'Dinner'});if(result.error){say(result.error.message,true);return;}added++;
    }
    await loadAll();say(added?`Suggested ${added} dinner(s), prioritising ingredients in your pantry.`:'Your dinner slots are already filled.');
  }

  function editExpiry(id){const item=pantry.find(x=>String(x.id)===String(id));if(!item)return;const value=prompt(`Expiry date for ${item.name} (YYYY-MM-DD). Leave blank to clear:`,item.expires_on||'');if(value===null)return;if(value && !/^\d{4}-\d{2}-\d{2}$/.test(value)){say('Please enter the date as YYYY-MM-DD.',true);return;}db().from('pantry_items').update({expires_on:value||null}).eq('id',id).eq('user_id',user.id).then(({error})=>{if(error)say(error.message,true);else loadAll();});}

  function renderBudget(){
    const weekStartDate=startWeek(),weekEnd=new Date(weekStartDate);weekEnd.setDate(weekEnd.getDate()+6);const key=`mealboard-budget-${user.id}`;const budget=Number(localStorage.getItem(key)||'75');const week=budgetEntries.filter(x=>x.spent_on>=dateISO(weekStartDate)&&x.spent_on<=dateISO(weekEnd));const total=week.reduce((n,x)=>n+Number(x.amount||0),0);const remaining=budget-total;
    $('pageContent').innerHTML=`<div class="hero"><p class="eyebrow">WEEKLY FOOD BUDGET</p><h3>Keep your food spending in view.</h3><p>Track purchases and compare them with the weekly target you set. This is a simple tracker, not a bank connection.</p><div class="budget-total">£${total.toFixed(2)} <small>spent this week</small></div><div class="budget-progress"><span style="width:${Math.min(100,budget?total/budget*100:0)}%"></span></div><p>${remaining>=0?`£${remaining.toFixed(2)} left from your £${budget.toFixed(2)} target`:`£${Math.abs(remaining).toFixed(2)} over your £${budget.toFixed(2)} target`}</p></div><div class="panel"><div class="section-head"><div><h3>Budget settings</h3><p class="muted">Set a weekly target and record food spending.</p></div></div><div class="toolbar"><label class="inline-label">Weekly target (£)<input id="weeklyBudgetInput" type="number" min="0" step="0.01" value="${budget.toFixed(2)}"></label><button class="small-btn" data-action="set-budget">Save target</button><button class="primary" data-action="add-budget">＋ Add spending</button></div></div><div class="section-head"><h3>This week's purchases</h3></div><div class="panel">${week.map(x=>`<div class="list-row"><span class="item-name">${esc(x.description||x.category||'Food purchase')}<small>${esc(x.spent_on)}</small></span><strong>£${Number(x.amount).toFixed(2)}</strong><button class="small-btn danger" data-action="delete-budget" data-id="${x.id}">Remove</button></div>`).join('')||'<div class="empty">No spending recorded this week yet.</div>'}</div>`;wirePageActions();
  }
  function setWeeklyBudget(){const v=Number($('weeklyBudgetInput').value);if(!Number.isFinite(v)||v<0){say('Enter a valid weekly budget.',true);return;}localStorage.setItem(`mealboard-budget-${user.id}`,String(v));renderBudget();say('Weekly budget saved on this device.');}
  async function addBudgetEntry(){const description=prompt('What did you buy?');if(!description?.trim())return;const amount=Number(prompt('How much did it cost in pounds?','0'));if(!Number.isFinite(amount)||amount<=0){say('Enter an amount greater than £0.',true);return;}const spent_on=prompt('Purchase date (YYYY-MM-DD):',dateISO(new Date()))||dateISO(new Date());if(!/^\d{4}-\d{2}-\d{2}$/.test(spent_on)){say('Use YYYY-MM-DD for the date.',true);return;}const {error}=await db().from('budget_entries').insert({user_id:user.id,description:description.trim(),amount,spent_on});if(error)say(error.message,true);else await loadAll();}
  async function deleteBudgetEntry(id){const {error}=await db().from('budget_entries').delete().eq('id',id).eq('user_id',user.id);if(error)say(error.message,true);else await loadAll();}

  function renderInsights(){
    const start=startWeek(),end=new Date(start);end.setDate(end.getDate()+6);const week=plan.filter(p=>p.meal_date>=dateISO(start)&&p.meal_date<=dateISO(end));const counts={};week.forEach(p=>{const r=recipeById(p.recipe_id);if(r)counts[r.category||'Other']=(counts[r.category||'Other']||0)+1;});const top=Object.entries(counts).sort((a,b)=>b[1]-a[1])[0];const savedFav=recipes.filter(r=>favourites.some(f=>f.recipe_id===r.id));
    $('pageContent').innerHTML=`<div class="hero"><p class="eyebrow">YOUR KITCHEN, AT A GLANCE</p><h3>Your MealBoard activity.</h3><p>A simple summary based on the recipes and plans saved to your account.</p></div><div class="stats"><div class="stat-card"><span>Total recipes</span><strong>${recipes.length}</strong></div><div class="stat-card"><span>Meals planned this week</span><strong>${week.length}</strong></div><div class="stat-card"><span>Favourite recipes</span><strong>${savedFav.length}</strong></div><div class="stat-card"><span>Pantry items</span><strong>${pantry.length}</strong></div><div class="stat-card"><span>Shopping completed</span><strong>${shopping.filter(x=>x.checked).length}</strong></div><div class="stat-card"><span>Shopping remaining</span><strong>${shopping.filter(x=>!x.checked).length}</strong></div><div class="stat-card"><span>Meal-planning streak</span><strong>${getMealStreak()} days</strong></div></div><div class="section-head"><h3>Weekly report</h3><button class="primary" data-action="weekly-report">Download report</button></div><div class="panel"><h3>Meal mix this week</h3>${Object.entries(counts).map(([k,v])=>`<div class="insight-row"><span>${esc(k)}</span><div class="insight-track"><i style="width:${Math.max(5,v/Math.max(1,week.length)*100)}%"></i></div><strong>${v}</strong></div>`).join('')||'<p class="muted">Plan some meals to see your weekly breakdown.</p>'}<p class="muted">${top?`Your most-planned category this week is ${esc(top[0])}.`:''}</p></div>`;
    wirePageActions();
  }

  async function loadHousehold(){
    household=null;householdMembers=[];householdMeals=[];
    const memberships=await db().from('household_members').select('household_id,role').eq('user_id',user.id).limit(1);
    if(memberships.error||!memberships.data?.length)return;
    const hid=memberships.data[0].household_id;const [h,m,meals]=await Promise.all([db().from('households').select('*').eq('id',hid).maybeSingle(),db().from('household_members').select('user_id,role,created_at').eq('household_id',hid),db().from('household_meals').select('*').eq('household_id',hid).order('meal_date')]);
    if(!h.error)household=h.data;if(!m.error)householdMembers=m.data||[];if(!meals.error)householdMeals=meals.data||[];
  }
  function renderHousehold(){
    if(!household){$('pageContent').innerHTML=`<div class="hero"><p class="eyebrow">PLAN TOGETHER</p><h3>A shared space for your household.</h3><p>Create a household and share a simple meal board with people you trust. Your personal recipes, pantry and shopping data remain private.</p></div><div class="plans-grid"><div class="plan-card"><span class="plan-label">START A SPACE</span><h3>Create household</h3><p class="plan-desc">Create a household and get an invite code to share privately.</p><button class="primary" data-action="create-household">Create household</button></div><div class="plan-card"><span class="plan-label">JOIN A SPACE</span><h3>JOIN A SPACE</h3><p class="plan-desc">Enter an invite code shared by the household owner.</p><button class="secondary" data-action="join-household">Enter invite code</button></div></div><p class="muted small-note">Household sharing needs the included Supabase database upgrade to be installed first.</p>`;return;}
    $('pageContent').innerHTML=`<div class="hero"><p class="eyebrow">SHARED HOUSEHOLD</p><h3>${esc(household.name)}</h3><p>Invite code: <strong class="invite-code">${esc(household.invite_code)}</strong> — share this code only with people you trust.</p></div><div class="stats"><div class="stat-card"><span>Members</span><strong>${householdMembers.length}</strong></div><div class="stat-card"><span>Shared meals</span><strong>${householdMeals.length}</strong></div></div><div class="panel"><h3>Household members</h3>${householdMembers.map(m=>`<div class="list-row"><span class="item-name">${m.user_id===user.id?'You':`Member ${esc(m.user_id.slice(0,8))}`} </span><span class="tag">${esc(m.role)}</span></div>`).join('')}</div><div class="panel" style="margin-top:16px"><div class="section-head"><div><h3>Shared meal board</h3><p class="muted">Add a meal idea for everyone in your household.</p></div><button class="primary" data-action="add-household-meal">＋ Add meal</button></div>${householdMeals.map(m=>`<div class="list-row"><span class="item-name">${esc(m.meal_name)}<small>${esc(m.meal_date)} · ${esc(m.meal_type)}</small></span><span class="qty">${esc(m.notes||'')}</span></div>`).join('')||'<p class="muted">No shared meals yet.</p>'}</div>`;
  }
  async function createHousehold(){const name=prompt('Give your household a name:','Our Household');if(!name?.trim())return;const code=Math.random().toString(36).slice(2,8).toUpperCase();const {data,error}=await db().from('households').insert({name:name.trim(),invite_code:code,owner_id:user.id}).select('id').single();if(error){say(error.message,true);return;}const joined=await db().from('household_members').insert({household_id:data.id,user_id:user.id,role:'owner'});if(joined.error){say(joined.error.message,true);return;}await loadAll();showPage('household');say('Household created. Share the invite code with your household members.');}
  async function joinHousehold(){const code=prompt('Enter the household invite code:');if(!code?.trim())return;const {error}=await db().rpc('join_household',{p_invite_code:code.trim().toUpperCase()});if(error){say(error.message,true);return;}await loadAll();showPage('household');say('You joined the household.');}
  async function addHouseholdMeal(){const meal_name=prompt('Meal idea:');if(!meal_name?.trim())return;const meal_date=prompt('Date (YYYY-MM-DD):',dateISO(new Date()));if(!meal_date||!/^\d{4}-\d{2}-\d{2}$/.test(meal_date)){say('Enter the date as YYYY-MM-DD.',true);return;}const meal_type=prompt('Meal type (Breakfast, Lunch or Dinner):','Dinner')||'Dinner';const {error}=await db().from('household_meals').insert({household_id:household.id,created_by:user.id,meal_name:meal_name.trim(),meal_date,meal_type});if(error)say(error.message,true);else{await loadAll();showPage('household');}}

   installUpgradeNavigation();
      // ==========================================
  // MEALBOARD 2.1 — SETTINGS AND PLUS
  // ==========================================

  function getMealBoardPrefs() {
    try {
      return JSON.parse(
        localStorage.getItem(`mealboard-prefs-${user.id}`) || "{}"
      );
    } catch {
      return {};
    }
  }

  function saveMealBoardPrefs(prefs) {
    localStorage.setItem(
      `mealboard-prefs-${user.id}`,
      JSON.stringify(prefs)
    );
    applyPreferences(prefs);
  }

  function applyPreferences(prefs = {}) {
    const theme = ["green", "ocean", "berry"].includes(prefs.theme)
      ? prefs.theme
      : "green";

    document.body.dataset.theme = theme;

    document.body.classList.toggle(
      "compact-mode",
      prefs.compact === true
    );

    document.body.classList.toggle(
      "reduce-motion",
      prefs.animations === false
    );
  }

  function renderPremium() {
    const enabled =
      localStorage.getItem(`mealboard-plus-test-${user.id}`) === "true";

    $("pageContent").innerHTML = `
      <div class="plus-hero">
        <div class="plus-copy">
          <p class="eyebrow">MEALBOARD PLUS</p>
          <h2>More control over your kitchen.</h2>
          <p>
            Explore extra themes, interface preferences
            and a more personalised MealBoard experience.
          </p>
        </div>
        <div class="plus-orbit">✦</div>
      </div>

      <div class="plus-feature-strip">
        <div class="plan-card">
          <h3>✦ Extra themes</h3>
          <p>Choose from Forest, Ocean and Berry colour styles.</p>
        </div>

        <div class="plan-card">
          <h3>⚙ Personalisation</h3>
          <p>Adjust your workspace and interface preferences.</p>
        </div>

        <div class="plan-card">
          <h3>◈ Interface effects</h3>
          <p>Enjoy smoother transitions and interactive effects.</p>
        </div>
      </div>

      <div class="panel plus-test-panel">
        <div>
          <p class="eyebrow">DEVELOPER TEST ACCESS</p>
          <h3>${enabled ? "Plus test access is enabled" : "Try MealBoard Plus"}</h3>
          <p class="muted">
            This is a free local test switch. It does not take payment
            or create a real subscription.
          </p>
        </div>

        <button class="primary" data-action="toggle-premium-test">
          ${enabled ? "Disable Plus test" : "Enable free Plus test"}
        </button>
      </div>
    `;

    wirePageActions();
  }

  function renderSettings() {
    const prefs = getMealBoardPrefs();

    const plusEnabled =
      localStorage.getItem(`mealboard-plus-test-${user.id}`) === "true";

    $("pageContent").innerHTML = `
      <div class="settings-intro">
        <p class="eyebrow">YOUR WORKSPACE</p>
        <h3>Settings</h3>
        <p>Personalise how MealBoard looks and feels.</p>
      </div>

      <section class="settings-group">
        <div class="settings-heading">
          <div class="settings-icon">◐</div>
          <div>
            <h3>Appearance</h3>
            <p class="muted">Choose your preferred interface.</p>
          </div>
        </div>

        <label class="setting-row">
          <span>
            <strong>Colour theme</strong>
            <small>Choose a MealBoard colour style.</small>
          </span>

          <select id="settingTheme" ${plusEnabled ? "" : "disabled"}>
            <option value="green" ${!prefs.theme || prefs.theme === "green" ? "selected" : ""}>Forest green</option>
            <option value="ocean" ${prefs.theme === "ocean" ? "selected" : ""}>Ocean blue</option>
            <option value="berry" ${prefs.theme === "berry" ? "selected" : ""}>Berry purple</option>
          </select>
        </label>

        ${!plusEnabled ? `
          <p class="muted small-note">
            Enable the free Plus test on the MealBoard Plus page to try extra themes.
          </p>
        ` : ""}
      </section>

      <section class="settings-group">
        <div class="settings-heading">
          <div class="settings-icon">⚙</div>
          <div>
            <h3>Workspace</h3>
            <p class="muted">Adjust your layout and effects.</p>
          </div>
        </div>

        <label class="setting-row">
          <span>
            <strong>Compact layout</strong>
            <small>Use a tighter layout with less spacing.</small>
          </span>
          <input id="settingCompact" type="checkbox"
            ${prefs.compact ? "checked" : ""}>
        </label>

        <label class="setting-row">
          <span>
            <strong>Interface animations</strong>
            <small>Turn hover and transition effects on or off.</small>
          </span>
          <input id="settingAnimations" type="checkbox"
            ${prefs.animations !== false ? "checked" : ""}>
        </label>
      </section>

      <section class="settings-group">
        <div class="settings-heading">
          <div class="settings-icon">◈</div>
          <div>
            <h3>Account</h3>
            <p class="muted">Your signed-in MealBoard account.</p>
          </div>
        </div>

        <div class="setting-row">
          <span>
            <strong>Email address</strong>
            <small>${esc(user.email || "MealBoard member")}</small>
          </span>
        </div>

        <div class="setting-row">
          <span>
            <strong>Plus test access</strong>
            <small>${plusEnabled ? "Enabled on this browser" : "Not enabled"}</small>
          </span>
          <button class="small-btn" data-page="premium">Manage</button>
        </div>
      </section>

      <div class="card-actions">
        <button class="primary" id="saveSettings">Save settings</button>
        <button class="secondary" id="resetSettings">Reset preferences</button>
      </div>
    `;

    $("saveSettings").addEventListener("click", () => {
      saveMealBoardPrefs({
        theme: $("settingTheme").value,
        compact: $("settingCompact").checked,
        animations: $("settingAnimations").checked
      });

      say("Your settings have been saved.");
    });

    $("resetSettings").addEventListener("click", () => {
      localStorage.removeItem(`mealboard-prefs-${user.id}`);

      applyPreferences({});
      renderSettings();

      say("Your settings have been reset.");
    });
  }
  function showPasswordRecovery() {
  let box = document.getElementById("passwordRecovery");

  if (!box) {
    box = document.createElement("div");
    box.id = "passwordRecovery";

    box.style.cssText = `
      position:fixed;
      inset:0;
      z-index:99999;
      display:flex;
      align-items:center;
      justify-content:center;
      padding:20px;
      background:rgba(0,0,0,.65);
    `;

    box.innerHTML = `
      <form id="passwordRecoveryForm"
        style="
          width:100%;
          max-width:420px;
          padding:30px;
          border-radius:20px;
          background:white;
          color:#17251d;
          box-shadow:0 20px 60px rgba(0,0,0,.25);
        ">

        <h2>Reset your password</h2>
        <p>Choose a new password for your MealBoard account.</p>

        <label>New password</label>
        <input id="newRecoveryPassword"
          type="password"
          minlength="8"
          required
          autocomplete="new-password"
          style="width:100%;padding:12px;margin:8px 0 16px">

        <label>Confirm password</label>
        <input id="confirmRecoveryPassword"
          type="password"
          minlength="8"
          required
          autocomplete="new-password"
          style="width:100%;padding:12px;margin:8px 0 16px">

        <button class="primary" type="submit">
          Save new password
        </button>

        <p id="recoveryMessage"></p>
      </form>
    `;

    document.body.appendChild(box);

    document.getElementById("passwordRecoveryForm")
      .addEventListener("submit", async e => {
        e.preventDefault();

        const password =
          document.getElementById("newRecoveryPassword").value;

        const confirm =
          document.getElementById("confirmRecoveryPassword").value;

        const message = document.getElementById("recoveryMessage");

        if (password.length < 8) {
          message.textContent = "Use at least 8 characters.";
          return;
        }

        if (password !== confirm) {
          message.textContent = "The passwords do not match.";
          return;
        }

        const button = e.target.querySelector("button");
        button.disabled = true;
        message.textContent = "Updating password...";

        const { error } = await db().auth.updateUser({
          password
        });

        button.disabled = false;

        if (error) {
          message.textContent = error.message;
          return;
        }

        message.textContent = "Password updated successfully!";

        setTimeout(async () => {
          box.remove();
          await db().auth.signOut();
          $("authMessage").textContent =
            "Your password has been changed. You can now log in.";
        }, 1200);
      });
  }

  box.style.display = "flex";
}
  init();
})();
(() => {
  // MEALBOARD LANGUAGE SYSTEM

const MB_TRANSLATIONS = {
  en: {
    dashboard:"Overview", planner:"Meal planner", recipes:"Recipes",
    shopping:"Shopping list", pantry:"Pantry", discover:"Discover",
    budget:"Budget", insights:"Insights", household:"Household",
    leftovers:"Leftovers", settings:"Settings", premium:"MealBoard Plus",

    settingsIntro:"YOUR WORKSPACE",
    settingsDescription:"Changes apply instantly and save automatically.",
    chooseLanguage:"Choose your MealBoard language.",
    appLanguage:"App language",
    arabicLayout:"Arabic enables right-to-left layout.",
    appearance:"Appearance",
    changeLook:"Change the look of MealBoard.",
    colourTheme:"Colour theme",
    preferredColour:"Choose your preferred colour style.",
    workspace:"Workspace",
    spacingEffects:"Control spacing and effects.",
    compactLayout:"Compact layout",
    reduceSpacing:"Reduce spacing throughout the app.",
    interfaceAnimations:"Interface animations",
    enableAnimations:"Enable or disable interface movement.",
    account:"Account",
    accountDescription:"Your MealBoard account.",
    emailAddress:"Email address",
    plusAccess:"Plus test access",
    enabled:"Enabled",
    notEnabled:"Not enabled",
    manage:"Manage",
    resetPreferences:"Reset preferences",
    settingsSaved:"Settings saved automatically.",
    preferencesReset:"Your preferences have been reset."
  },

  es: {
    dashboard:"Resumen", planner:"Planificador de comidas",
    recipes:"Recetas", shopping:"Lista de compras",
    pantry:"Despensa", discover:"Descubrir", budget:"Presupuesto",
    insights:"Estadísticas", household:"Hogar", leftovers:"Sobras",
    settings:"Configuración", premium:"MealBoard Plus",

    settingsIntro:"TU ESPACIO DE TRABAJO",
    settingsDescription:"Los cambios se guardan automáticamente.",
    chooseLanguage:"Elige el idioma de MealBoard.",
    appLanguage:"Idioma de la aplicación",
    arabicLayout:"El árabe activa el diseño de derecha a izquierda.",
    appearance:"Apariencia",
    changeLook:"Cambia el aspecto de MealBoard.",
    colourTheme:"Tema de color",
    preferredColour:"Elige tu estilo de color.",
    workspace:"Espacio de trabajo",
    spacingEffects:"Controla el espacio y los efectos.",
    compactLayout:"Diseño compacto",
    reduceSpacing:"Reduce el espacio en la aplicación.",
    interfaceAnimations:"Animaciones",
    enableAnimations:"Activa o desactiva las animaciones.",
    account:"Cuenta",
    accountDescription:"Tu cuenta de MealBoard.",
    emailAddress:"Correo electrónico",
    plusAccess:"Acceso de prueba Plus",
    enabled:"Activado",
    notEnabled:"No activado",
    manage:"Gestionar",
    resetPreferences:"Restablecer preferencias",
    settingsSaved:"Configuración guardada automáticamente.",
    preferencesReset:"Se han restablecido tus preferencias."
  },

  fr: {
    dashboard:"Aperçu", planner:"Planificateur de repas",
    recipes:"Recettes", shopping:"Liste de courses",
    pantry:"Garde-manger", discover:"Découvrir", budget:"Budget",
    insights:"Statistiques", household:"Foyer", leftovers:"Restes",
    settings:"Paramètres", premium:"MealBoard Plus",

    settingsIntro:"VOTRE ESPACE DE TRAVAIL",
    settingsDescription:"Les modifications sont enregistrées automatiquement.",
    chooseLanguage:"Choisissez la langue de MealBoard.",
    appLanguage:"Langue de l'application",
    arabicLayout:"L'arabe active la mise en page de droite à gauche.",
    appearance:"Apparence",
    changeLook:"Modifiez l'apparence de MealBoard.",
    colourTheme:"Thème de couleur",
    preferredColour:"Choisissez votre style de couleur.",
    workspace:"Espace de travail",
    spacingEffects:"Gérez l'espacement et les effets.",
    compactLayout:"Disposition compacte",
    reduceSpacing:"Réduire l'espacement dans l'application.",
    interfaceAnimations:"Animations",
    enableAnimations:"Activer ou désactiver les animations.",
    account:"Compte",
    accountDescription:"Votre compte MealBoard.",
    emailAddress:"Adresse e-mail",
    plusAccess:"Accès de test Plus",
    enabled:"Activé",
    notEnabled:"Non activé",
    manage:"Gérer",
    resetPreferences:"Réinitialiser les préférences",
    settingsSaved:"Paramètres enregistrés automatiquement.",
    preferencesReset:"Vos préférences ont été réinitialisées."
  },

  it: {
    dashboard:"Panoramica", planner:"Pianificatore pasti",
    recipes:"Ricette", shopping:"Lista della spesa",
    pantry:"Dispensa", discover:"Scopri", budget:"Budget",
    insights:"Statistiche", household:"Famiglia", leftovers:"Avanzi",
    settings:"Impostazioni", premium:"MealBoard Plus",

    settingsIntro:"IL TUO SPAZIO DI LAVORO",
    settingsDescription:"Le modifiche vengono salvate automaticamente.",
    chooseLanguage:"Scegli la lingua di MealBoard.",
    appLanguage:"Lingua dell'app",
    arabicLayout:"L'arabo attiva il layout da destra a sinistra.",
    appearance:"Aspetto",
    changeLook:"Modifica l'aspetto di MealBoard.",
    colourTheme:"Tema colore",
    preferredColour:"Scegli il tuo stile di colore.",
    workspace:"Spazio di lavoro",
    spacingEffects:"Gestisci spaziatura ed effetti.",
    compactLayout:"Layout compatto",
    reduceSpacing:"Riduci la spaziatura nell'app.",
    interfaceAnimations:"Animazioni",
    enableAnimations:"Attiva o disattiva le animazioni.",
    account:"Account",
    accountDescription:"Il tuo account MealBoard.",
    emailAddress:"Indirizzo email",
    plusAccess:"Accesso di prova Plus",
    enabled:"Attivato",
    notEnabled:"Non attivato",
    manage:"Gestisci",
    resetPreferences:"Reimposta preferenze",
    settingsSaved:"Impostazioni salvate automaticamente.",
    preferencesReset:"Le tue preferenze sono state reimpostate."
  },

  de: {
    dashboard:"Übersicht", planner:"Essensplaner",
    recipes:"Rezepte", shopping:"Einkaufsliste",
    pantry:"Vorratskammer", discover:"Entdecken", budget:"Budget",
    insights:"Einblicke", household:"Haushalt", leftovers:"Reste",
    settings:"Einstellungen", premium:"MealBoard Plus",

    settingsIntro:"DEIN ARBEITSBEREICH",
    settingsDescription:"Änderungen werden automatisch gespeichert.",
    chooseLanguage:"Wähle deine MealBoard-Sprache.",
    appLanguage:"App-Sprache",
    arabicLayout:"Arabisch aktiviert das Layout von rechts nach links.",
    appearance:"Darstellung",
    changeLook:"Ändere das Aussehen von MealBoard.",
    colourTheme:"Farbschema",
    preferredColour:"Wähle deinen bevorzugten Farbstil.",
    workspace:"Arbeitsbereich",
    spacingEffects:"Abstände und Effekte steuern.",
    compactLayout:"Kompaktes Layout",
    reduceSpacing:"Abstände in der App reduzieren.",
    interfaceAnimations:"Animationen",
    enableAnimations:"Animationen aktivieren oder deaktivieren.",
    account:"Konto",
    accountDescription:"Dein MealBoard-Konto.",
    emailAddress:"E-Mail-Adresse",
    plusAccess:"Plus-Testzugang",
    enabled:"Aktiviert",
    notEnabled:"Nicht aktiviert",
    manage:"Verwalten",
    resetPreferences:"Einstellungen zurücksetzen",
    settingsSaved:"Einstellungen automatisch gespeichert.",
    preferencesReset:"Deine Einstellungen wurden zurückgesetzt."
  },

  ar: {
    dashboard:"نظرة عامة", planner:"مخطط الوجبات",
    recipes:"الوصفات", shopping:"قائمة التسوق",
    pantry:"المخزن", discover:"اكتشف", budget:"الميزانية",
    insights:"الإحصاءات", household:"العائلة",
    leftovers:"بقايا الطعام", settings:"الإعدادات",
    premium:"MealBoard Plus",

    settingsIntro:"مساحة العمل الخاصة بك",
    settingsDescription:"يتم حفظ التغييرات تلقائيًا.",
    chooseLanguage:"اختر لغة MealBoard.",
    appLanguage:"لغة التطبيق",
    arabicLayout:"تفعيل تخطيط الكتابة من اليمين إلى اليسار.",
    appearance:"المظهر",
    changeLook:"غيّر مظهر MealBoard.",
    colourTheme:"نسق الألوان",
    preferredColour:"اختر نمط الألوان المفضل لديك.",
    workspace:"مساحة العمل",
    spacingEffects:"تحكم في المسافات والتأثيرات.",
    compactLayout:"التخطيط المضغوط",
    reduceSpacing:"تقليل المسافات في التطبيق.",
    interfaceAnimations:"الحركات",
    enableAnimations:"تفعيل حركات الواجهة أو تعطيلها.",
    account:"الحساب",
    accountDescription:"حساب MealBoard الخاص بك.",
    emailAddress:"البريد الإلكتروني",
    plusAccess:"صلاحية Plus التجريبية",
    enabled:"مفعّل",
    notEnabled:"غير مفعّل",
    manage:"إدارة",
    resetPreferences:"إعادة ضبط التفضيلات",
    settingsSaved:"تم حفظ الإعدادات تلقائيًا.",
    preferencesReset:"تمت إعادة ضبط تفضيلاتك."
  }
};

function mbLanguage(key) {
  const language = getMealBoardPrefs().language || "en";
  return MB_TRANSLATIONS[language]?.[key] ||
         MB_TRANSLATIONS.en[key] || key;
}


const MB_DASHBOARD_TEXT = {
  en: {
    morning:"Good morning", afternoon:"Good afternoon", evening:"Good evening",
    welcome:"YOUR KITCHEN HQ", intro:"Your kitchen is organised. Let's make this week delicious.",
    plan:"Plan my week", overview:"Your overview", overviewDesc:"Here's how your kitchen is doing.",
    saved:"Saved recipes", collection:"Your recipe collection",
    meals:"Meals planned", week:"This week",
    shopping:"Shopping left", completed:"items completed",
    actions:"Quick actions", actionsDesc:"Jump straight into your kitchen tools.",
    explore:"Explore your collection", organise:"Organise your week",
    essentials:"Check your essentials", pantry:"My pantry",
    ingredients:"Check your ingredients", recent:"Recently added recipes",
    inspiration:"Your latest kitchen inspiration", all:"View all",
    ready:"Your recipe space is ready", first:"Add your first recipe to get started.",
    add:"Add a recipe"
  },
  es: {
    morning:"Buenos días", afternoon:"Buenas tardes", evening:"Buenas noches",
    welcome:"TU COCINA", intro:"Tu cocina está organizada. ¡Hagamos deliciosa esta semana!",
    plan:"Planificar mi semana", overview:"Tu resumen", overviewDesc:"Así está tu cocina.",
    saved:"Recetas guardadas", collection:"Tu colección de recetas",
    meals:"Comidas planificadas", week:"Esta semana",
    shopping:"Compras pendientes", completed:"artículos completados",
    actions:"Acciones rápidas", actionsDesc:"Accede directamente a tus herramientas.",
    explore:"Explora tu colección", organise:"Organiza tu semana",
    essentials:"Revisa tus productos", pantry:"Mi despensa",
    ingredients:"Revisa tus ingredientes", recent:"Recetas añadidas recientemente",
    inspiration:"Tu inspiración culinaria", all:"Ver todas",
    ready:"Tu espacio de recetas está listo", first:"Añade tu primera receta para empezar.",
    add:"Añadir receta"
  },
  fr: {
    morning:"Bonjour", afternoon:"Bon après-midi", evening:"Bonsoir",
    welcome:"VOTRE CUISINE", intro:"Votre cuisine est organisée. Rendons cette semaine délicieuse.",
    plan:"Planifier ma semaine", overview:"Votre aperçu", overviewDesc:"Voici l'état de votre cuisine.",
    saved:"Recettes enregistrées", collection:"Votre collection de recettes",
    meals:"Repas planifiés", week:"Cette semaine",
    shopping:"Achats restants", completed:"articles terminés",
    actions:"Actions rapides", actionsDesc:"Accédez directement à vos outils.",
    explore:"Explorer votre collection", organise:"Organiser votre semaine",
    essentials:"Vérifier vos essentiels", pantry:"Mon garde-manger",
    ingredients:"Vérifier vos ingrédients", recent:"Recettes récemment ajoutées",
    inspiration:"Votre inspiration culinaire", all:"Tout voir",
    ready:"Votre espace recettes est prêt", first:"Ajoutez votre première recette pour commencer.",
    add:"Ajouter une recette"
  },
  it: {
    morning:"Buongiorno", afternoon:"Buon pomeriggio", evening:"Buonasera",
    welcome:"LA TUA CUCINA", intro:"La tua cucina è organizzata. Rendiamo deliziosa questa settimana.",
    plan:"Pianifica la mia settimana", overview:"La tua panoramica", overviewDesc:"Ecco come sta andando la tua cucina.",
    saved:"Ricette salvate", collection:"La tua raccolta di ricette",
    meals:"Pasti pianificati", week:"Questa settimana",
    shopping:"Acquisti rimanenti", completed:"articoli completati",
    actions:"Azioni rapide", actionsDesc:"Accedi direttamente agli strumenti della cucina.",
    explore:"Esplora la raccolta", organise:"Organizza la settimana",
    essentials:"Controlla gli essenziali", pantry:"La mia dispensa",
    ingredients:"Controlla gli ingredienti", recent:"Ricette aggiunte di recente",
    inspiration:"La tua ispirazione culinaria", all:"Visualizza tutto",
    ready:"Il tuo spazio ricette è pronto", first:"Aggiungi la tua prima ricetta per iniziare.",
    add:"Aggiungi una ricetta"
  },
  de: {
    morning:"Guten Morgen", afternoon:"Guten Nachmittag", evening:"Guten Abend",
    welcome:"DEINE KÜCHE", intro:"Deine Küche ist organisiert. Machen wir diese Woche köstlich.",
    plan:"Meine Woche planen", overview:"Deine Übersicht", overviewDesc:"So läuft es in deiner Küche.",
    saved:"Gespeicherte Rezepte", collection:"Deine Rezeptsammlung",
    meals:"Geplante Mahlzeiten", week:"Diese Woche",
    shopping:"Noch einzukaufen", completed:"Artikel erledigt",
    actions:"Schnellaktionen", actionsDesc:"Greife direkt auf deine Küchentools zu.",
    explore:"Sammlung erkunden", organise:"Woche organisieren",
    essentials:"Einkauf prüfen", pantry:"Meine Vorratskammer",
    ingredients:"Zutaten prüfen", recent:"Zuletzt hinzugefügte Rezepte",
    inspiration:"Deine kulinarische Inspiration", all:"Alle anzeigen",
    ready:"Dein Rezeptbereich ist bereit", first:"Füge dein erstes Rezept hinzu.",
    add:"Rezept hinzufügen"
  },
  ar: {
    morning:"صباح الخير", afternoon:"مساء الخير", evening:"مساء الخير",
    welcome:"مطبخك", intro:"مطبخك منظم. لنجعل هذا الأسبوع لذيذًا.",
    plan:"خطط لأسبوعي", overview:"نظرة عامة", overviewDesc:"إليك حالة مطبخك.",
    saved:"الوصفات المحفوظة", collection:"مجموعة وصفاتك",
    meals:"الوجبات المخططة", week:"هذا الأسبوع",
    shopping:"مشتريات متبقية", completed:"عناصر مكتملة",
    actions:"إجراءات سريعة", actionsDesc:"انتقل مباشرة إلى أدوات مطبخك.",
    explore:"استكشف مجموعتك", organise:"نظم أسبوعك",
    essentials:"تحقق من احتياجاتك", pantry:"مخزني",
    ingredients:"تحقق من المكونات", recent:"الوصفات المضافة حديثًا",
    inspiration:"أحدث إلهاماتك في المطبخ", all:"عرض الكل",
    ready:"مساحة وصفاتك جاهزة", first:"أضف وصفتك الأولى للبدء.",
    add:"أضف وصفة"
  }
};

function mbDashboardLanguage(key) {
  const lang = getMealBoardPrefs().language || "en";
  return MB_DASHBOARD_TEXT[lang]?.[key] || MB_DASHBOARD_TEXT.en[key] || key;
}



  const $ = id => document.getElementById(id);
  const config = window.MEALBOARD_CONFIG || {};
  let supabase = null, user = null, page = "dashboard", authMode = "login";
  let recipes = [], plan = [], shopping = [], pantry = [], favourites = [], budgetEntries = [], leftovers = [], household = null, householdMembers = [], householdMeals = [];
  let itemMode = "shopping", cookingTimerInterval = null, cookingTimerTimeout = null;
  const today = new Date(); today.setHours(0,0,0,0);
  const dateISO = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const startWeek = () => { const d=new Date(today); d.setDate(d.getDate()-((d.getDay()+6)%7)); return d; };
  const weekStart = dateISO(startWeek());
  const say = (msg, error=false) => { $("notice").textContent=msg; $("notice").classList.remove("hidden","error"); if(error)$("notice").classList.add("error"); window.scrollTo({top:0,behavior:"smooth"}); };
  const clearNotice = () => $("notice").classList.add("hidden");
  const db = () => supabase;

  async function init() {
    if (!config.supabaseUrl || config.supabaseUrl.includes("PASTE_") || !config.supabaseAnonKey || config.supabaseAnonKey.includes("PASTE_")) {
      $("authMessage").textContent = "First add your Supabase URL and publishable key in config.js.";
      $("authSubmit").disabled = true; return;
    }
    if (!window.supabase?.createClient) { $("authMessage").textContent="Could not load the Supabase library. Check your internet connection."; return; }
    supabase = window.supabase.createClient(
      window.MEALBOARD_CONFIG.supabaseUrl,
      window.MEALBOARD_CONFIG.supabaseAnonKey
    );
    const {data:{session}} = await db().auth.getSession();
    if (session) { user=session.user; await enterApp(); }
    db().auth.onAuthStateChange(async (event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        showPasswordRecovery();
        return;
      }

      if (session && !user) {
        user = session.user;
        await enterApp();
      }

      if (!session) {
        user = null;
        $("appView").classList.add("hidden");
        $("authView").classList.remove("hidden");
      }
    });
  }

  $("toggleAuth").addEventListener("click", () => {
    authMode = authMode === "login" ? "signup" : "login";
    $("authSubmit").textContent = authMode === "login" ? "Log in" : "Create account";
    $("toggleAuth").textContent = authMode === "login" ? "New here? Create an account" : "Already have an account? Log in";
    $("password").autocomplete = authMode === "login" ? "current-password" : "new-password";
    $("authMessage").textContent = "";
  });
// MEALBOARD PASSWORD RESET BUTTON
const forgotBtn = document.createElement("button");
forgotBtn.type = "button";
forgotBtn.className = "secondary";
forgotBtn.textContent = "Forgot password?";
forgotBtn.style.marginTop = "12px";

$("authForm").after(forgotBtn);

forgotBtn.addEventListener("click", async () => {
  const email = $("email").value.trim();

  if (!email) {
    $("authMessage").textContent = "Enter your email address first.";
    return;
  }

  forgotBtn.disabled = true;
  $("authMessage").textContent = "Sending password reset email...";

  const { error } = await db().auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin + window.location.pathname
  });

  forgotBtn.disabled = false;

  $("authMessage").textContent = error
    ? error.message
    : "If an account exists for that email, a password reset link has been sent. Check your inbox and spam folder.";
});
  $("authForm").addEventListener("submit", async e => {
    e.preventDefault(); $("authSubmit").disabled=true; $("authMessage").textContent="Connecting…";
    const email=$("email").value.trim(), password=$("password").value;
    const result = authMode === "login" ? await db().auth.signInWithPassword({email,password}) : await db().auth.signUp({email,password});
    $("authSubmit").disabled=false;
    if (result.error) $("authMessage").textContent=result.error.message;
    else if (authMode==="signup" && !result.data.session) $("authMessage").textContent="Account created. Check your email to confirm it, then log in.";
    else if (result.data.user) { user=result.data.user; await enterApp(); }
  });

  $("logoutBtn").addEventListener("click", async()=>{ await db().auth.signOut(); user=null; $("appView").classList.add("hidden"); $("authView").classList.remove("hidden"); });
  $("refreshBtn").addEventListener("click", loadAll);
  // Handle navigation buttons in both the sidebar menu and the Plus promo.
  document.addEventListener("click", e=>{
    const b = e.target.closest("button[data-page], a[data-page]");
    if(b && $("appView").contains(b)) showPage(b.dataset.page);
  });
  document.querySelectorAll("[data-close]").forEach(b=>b.addEventListener("click",()=>$(b.dataset.close).close()));
  $("recipeForm").addEventListener("submit", saveRecipe);
  $("itemForm").addEventListener("submit", saveItem);

  async function enterApp() {
  $("authView").classList.add("hidden");
  $("appView").classList.remove("hidden");

  $("userEmail").textContent = user.email || "MealBoard member";

  applyPreferences(getMealBoardPrefs());
  applyMealBoardLanguage();

  $("dateLabel").textContent = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long"
  }).format(new Date()).toUpperCase();

  installUpgradeNavigation();
  installThemeControl();

  await loadAll();

  showPage("dashboard");
}

  async function loadAll() {
    clearNotice();
    const tables = ["recipes","meal_entries","shopping_items","pantry_items","favourites"];
    const results = await Promise.all(tables.map(t=>db().from(t).select("*").eq("user_id",user.id)));
    const failed=results.find(r=>r.error);
    if(failed){say(failed.error.message+" — check that your Supabase security policies are installed.",true);return;}
    [recipes,plan,shopping,pantry,favourites]=results.map(r=>r.data||[]);
    // New modules are optional until the included SQL upgrade has been run.
    const budgetResult = await db().from("budget_entries").select("*").eq("user_id",user.id).order("spent_on",{ascending:false});
    budgetEntries = budgetResult.error ? [] : (budgetResult.data||[]);
    const leftoversResult = await db().from("leftover_items").select("*").eq("user_id",user.id).order("created_at",{ascending:false});
    leftovers = leftoversResult.error ? [] : (leftoversResult.data||[]);
    await loadHousehold();
    showPage(page);
  }

function showPage(name) {
  page = name;
  document.body.dataset.page = name;
  $("pageContent").dataset.page = name;
  clearNotice();

  document.querySelectorAll(".nav-item[data-page]").forEach(button => {
    button.classList.toggle("active", button.dataset.page === name);
  });

  const pageTitles = {
    dashboard: "dashboard",
    planner: "planner",
    recipes: "recipes",
    shopping: "shopping",
    pantry: "pantry",
    premium: "premium",
    discover: "discover",
    budget: "budget",
    insights: "insights",
    household: "household",
    leftovers: "leftovers",
    settings: "settings"
  };

  $("pageTitle").textContent = mbLanguage(pageTitles[name] || "dashboard");

  const pages = {
    dashboard: renderDashboard,
    planner: renderPlanner,
    recipes: renderRecipes,
    shopping: renderShopping,
    pantry: renderPantry,
    premium: renderPremium,
    discover: renderDiscover,
    budget: renderBudget,
    insights: renderInsights,
    household: renderHousehold,
    leftovers: renderLeftovers,
    settings: renderSettings
  };

  (pages[name] || renderDashboard)();
}

// Restored core pages that were missing from the uploaded file.
function shoppingCategory(name) {
  const n = String(name || "").toLowerCase();
  if (/fruit|apple|banana|berry|orange|vegetable|carrot|onion|potato|tomato|pepper|lettuce/.test(n)) return "Fruit & vegetables";
  if (/milk|cheese|yoghurt|yogurt|butter|cream|egg/.test(n)) return "Dairy & eggs";
  if (/chicken|beef|pork|fish|salmon|meat/.test(n)) return "Meat & fish";
  if (/bread|pasta|rice|flour|oat|cereal/.test(n)) return "Bakery & grains";
  return "Other";
}

function renderPlanner() {
  const start = startWeek();
  const days = Array.from({length:7}, (_,i) => {
    const d = new Date(start);
    d.setDate(d.getDate()+i);
    return d;
  });
  const types = ["Breakfast","Lunch","Dinner"];

  $("pageContent").innerHTML = `
    <div class="section-head">
      <div>
        <h3>Your weekly meal plan</h3>
        <p class="muted">Plan breakfast, lunch and dinner for the week.</p>
      </div>
      <button class="primary" data-action="suggest-week">✧ Suggest my week</button>
    </div>
    <div class="planner-grid">
      ${days.map(d => {
        const date = dateISO(d);
        return `
          <section class="panel planner-day">
            <h3>${d.toLocaleDateString("en-GB",{weekday:"long"})}</h3>
            <p class="muted">${d.toLocaleDateString("en-GB",{day:"numeric",month:"short"})}</p>
            ${types.map(type => {
              const meal = plan.find(p => p.meal_date===date && p.meal_type===type);
              const recipe = meal && recipeById(meal.recipe_id);
              return `
                <div class="planned-slot">
                  <strong>${type}</strong>
                  ${meal
                    ? `<span>${esc(recipe?.name || "Recipe unavailable")}</span>
                       <button class="small-btn" data-action="remove-meal" data-id="${esc(meal.id)}">Remove</button>`
                    : `<button class="small-btn" data-action="plan-meal" data-date="${date}" data-type="${type}">＋ Add meal</button>`
                  }
                </div>`;
            }).join("")}
          </section>`;
      }).join("")}
    </div>`;
  wirePageActions();
}

function renderShopping() {
  const groups = [
    "Fruit & vegetables",
    "Dairy & eggs",
    "Meat & fish",
    "Bakery & grains",
    "Other"
  ];

  $("pageContent").innerHTML = `
    <div class="section-head">
      <div>
        <h3>Your shopping list</h3>
        <p class="muted">
          ${shopping.filter(x=>!x.checked).length} items left ·
          ${shopping.filter(x=>x.checked).length} completed
        </p>
      </div>
      <div class="card-actions">
        <button class="secondary" data-action="generate-week-shopping">Generate from this week</button>
        <button class="primary" data-action="add-shopping">＋ Add item</button>
      </div>
    </div>
    <div class="panel">
      ${groups.map(group => {
        const items = shopping.filter(x => shoppingCategory(x.name)===group);
        return items.length ? `
          <section class="shopping-group">
            <h3>${group}</h3>
            ${items.map(x => `
              <div class="list-row">
                <label class="item-name">
                  <input type="checkbox" data-shopping-check="${esc(x.id)}" ${x.checked?"checked":""}>
                  ${esc(x.name)}
                  <small>${esc(x.quantity||"")}</small>
                </label>
                <button class="small-btn danger" data-action="delete-shopping" data-id="${esc(x.id)}">Remove</button>
              </div>
            `).join("")}
          </section>` : "";
      }).join("") || `
        <div class="empty">
          <h3>Your list is empty</h3>
          <p>Add an item or generate a list from your meal plan.</p>
        </div>`
      }
      <div class="card-actions">
        <button class="secondary" data-action="clear-checked">Clear completed items</button>
      </div>
    </div>`;
  wirePageActions();
}

function renderPantry() {
  const sorted = [...pantry].sort((a,b) =>
    String(a.expires_on||"9999").localeCompare(String(b.expires_on||"9999"))
  );

  $("pageContent").innerHTML = `
    <div class="section-head">
      <div>
        <h3>Your pantry</h3>
        <p class="muted">Keep track of ingredients you already have.</p>
      </div>
      <button class="primary" data-action="add-pantry">＋ Add ingredient</button>
    </div>
    <div class="panel">
      ${sorted.map(x => `
        <div class="list-row">
          <div class="pantry-name">
            <span class="item-name">${esc(x.name)}</span>
            <small>${esc(x.quantity||"")}</small>
          </div>
          <span class="expiry-label">
            ${x.expires_on ? `Date: ${esc(x.expires_on)}` : "No date set"}
          </span>
          <button class="small-btn" data-action="edit-expiry" data-id="${esc(x.id)}">Edit date</button>
          <button class="small-btn danger" data-action="delete-pantry" data-id="${esc(x.id)}">Remove</button>
        </div>
      `).join("") || `
        <div class="empty">
          <h3>Your pantry is empty</h3>
          <p>Add ingredients you already have at home.</p>
        </div>`
      }
    </div>`;
  wirePageActions();
}


function wirePageActions() {
  const root = $("pageContent");
  if (!root) return;

  root.onclick = async (e) => {
    const button = e.target.closest(
      "button[data-action], button[data-go], a[data-go]"
    );

    if (!button || !root.contains(button)) return;

    e.preventDefault();

    // Navigation Quick Actions
    if (button.dataset.go) {
      showPage(button.dataset.go);
      return;
    }

    // Actions such as adding recipes and shopping items
    if (button.dataset.action) {
      await handleAction(button.dataset.action, button.dataset);
    }
  };

  root.onchange = (e) => {
    const input = e.target.closest("input[data-shopping-check]");

    if (input && root.contains(input)) {
      updateShopping(input.dataset.shoppingCheck, {
        checked: input.checked
      });
    }
  };
}


const recipeById=id=>recipes.find(r=>r.id===id);

  function renderPremium() {
    $("pageContent").innerHTML=`
      <div class="hero">
        <p class="eyebrow">✦ THE NEXT LEVEL OF MEALBOARD</p>
        <h3>Make your kitchen work even smarter.</h3>
        <p>MealBoard Plus is a preview of extra tools we're planning for people who want more from their meal planning.</p>
        <button class="primary" data-action="premium-preview">Explore the Plus preview →</button>
      </div>
      <div class="section-head"><div><h3>What could be included?</h3><p class="muted">A look at the features planned for MealBoard Plus.</p></div><span class="tag">COMING SOON</span></div>
      <div class="grid">
        <article class="recipe-card"><div class="recipe-top"><span class="tag">✦ SMART PLANNING</span></div><h4>Smarter meal suggestions</h4><p>Get meal ideas based on your saved recipes, plans and ingredients you already have.</p></article>
        <article class="recipe-card"><div class="recipe-top"><span class="tag">♡ COLLECTIONS</span></div><h4>Recipe collections</h4><p>Organise recipes into more collections for occasions, favourites and family meals.</p></article>
        <article class="recipe-card"><div class="recipe-top"><span class="tag">✓ SHOPPING</span></div><h4>More shopping tools</h4><p>Plan multiple shopping lists and keep different shops or occasions organised.</p></article>
        <article class="recipe-card"><div class="recipe-top"><span class="tag">◐ PERSONALISE</span></div><h4>Custom themes</h4><p>Choose different looks and personalise your MealBoard workspace.</p></article>
        <article class="recipe-card"><div class="recipe-top"><span class="tag">⌂ FAMILY</span></div><h4>Family planning</h4><p>Make it easier to organise meals and shopping for a household.</p></article>
        <article class="recipe-card"><div class="recipe-top"><span class="tag">✧ INSIGHTS</span></div><h4>Helpful meal insights</h4><p>See useful summaries of your meal plans and recipe choices.</p></article>
      </div>
      <div class="panel" style="margin-top:22px;padding:22px">
        <p class="eyebrow">EARLY PREVIEW</p><h3 style="margin:6px 0">MealBoard Plus</h3>
        <p class="muted">Proposed price: <strong>£3.99/month</strong>. This is a concept only; subscriptions, payments and paid feature access are not connected.</p>
        <button class="small-btn" data-action="premium-preview">Got it</button>
      </div>`;
    wirePageActions();
  }

  

function renderDashboard() {
  const start = startWeek();
  const end = new Date(start);
  end.setDate(end.getDate() + 6);

  const count = plan.filter(
    p => p.meal_date >= dateISO(start) &&
         p.meal_date <= dateISO(end)
  ).length;

  const remaining = shopping.filter(x => !x.checked).length;
  const completed = shopping.filter(x => x.checked).length;

  const today = new Date();
  const greeting = today.getHours() < 12
    ? mbDashboardLanguage("morning")
    : today.getHours() < 18
      ? mbDashboardLanguage("afternoon")
      : mbDashboardLanguage("evening");

  const t = mbDashboardLanguage;

  $("pageContent").innerHTML = `
    <div class="dashboard-welcome">
      <div>
        <p class="eyebrow">✦ ${t("welcome")}</p>
        <h2>${greeting}!</h2>
        <p>${t("intro")}</p>
        <button class="primary" data-go="planner">
          ${t("plan")} →
        </button>
      </div>
      <div class="dashboard-welcome-icon">✦</div>
    </div>

    <div class="section-head">
      <div>
        <h3>${t("overview")}</h3>
        <p class="muted">${t("overviewDesc")}</p>
      </div>
    </div>

    <div class="stats dashboard-stats">
      <div class="stat-card">
        <span>♡ ${t("saved")}</span>
        <strong>${recipes.length}</strong>
        <small>${t("collection")}</small>
      </div>

      <div class="stat-card">
        <span>▦ ${t("meals")}</span>
        <strong>${count}</strong>
        <small>${t("week")}</small>
      </div>

      <div class="stat-card">
        <span>🛒 ${t("shopping")}</span>
        <strong>${remaining}</strong>
        <small>${completed} ${t("completed")}</small>
      </div>
    </div>

    <div class="section-head">
      <div>
        <h3>${t("actions")}</h3>
        <p class="muted">${t("actionsDesc")}</p>
      </div>
    </div>

    <div class="dashboard-actions">
  <button class="dashboard-action" data-action="add-recipe">
    <span>＋</span>
    <strong>${t("add")}</strong>
    <small>Create a new recipe</small>
  </button>

  <button class="dashboard-action" data-go="planner">
    <span>▦</span>
    <strong>${mbLanguage("planner")}</strong>
    <small>${t("organise")}</small>
  </button>

  <button class="dashboard-action" data-action="add-shopping">
    <span>🛒</span>
    <strong>Add shopping item</strong>
    <small>Add something to your list</small>
  </button>

  <button class="dashboard-action" data-action="add-pantry">
    <span>⌂</span>
    <strong>Add pantry item</strong>
    <small>Update your ingredients</small>
  </button>

  <button class="dashboard-action" data-go="recipes">
    <span>♡</span>
    <strong>My recipes</strong>
    <small>Explore your collection</small>
  </button>

  <button class="dashboard-action" data-go="insights">
    <span>▥</span>
    <strong>Insights</strong>
    <small>View your kitchen statistics</small>
  </button>
  </div>`;

  wirePageActions();
}



  // Free, title-matched food photography via TheMealDB. If no close match exists,
  // keep a category fallback rather than showing a misleading unrelated dish.
  const recipePhotoCache = new Map();
  function recipePhoto(r) {
    const text = `${r.name || ""} ${r.category || ""}`.toLowerCase();
    let id = "photo-1547592180-85f173990554";
    if (/pizza/.test(text)) id = "photo-1565299624946-b28f40a0ae38";
    else if (/pasta|spaghetti|noodle|macaroni/.test(text)) id = "photo-1473093295043-cdd812d0e601";
    else if (/breakfast|pancake|waffle|porridge|oat/.test(text)) id = "photo-1490645935967-10de6ba17061";
    else if (/dessert|cake|cookie|brownie|chocolate|ice cream/.test(text)) id = "photo-1488477181946-6428a0291777";
    else if (/burger|sandwich|toast/.test(text)) id = "photo-1568901346375-23c9450c58cd";
    else if (/soup|stew|curry/.test(text)) id = "photo-1547592180-85f173990554";
    return `https://images.unsplash.com/${id}?auto=format&fit=crop&w=900&q=82`;
  }

  function normalisePhotoName(value) {
    return String(value || "").toLowerCase().replace(/&/g, "and")
      .replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  }

  async function findAccurateRecipePhoto(name) {
    const key = normalisePhotoName(name);
    if (!key) return null;
    if (recipePhotoCache.has(key)) return recipePhotoCache.get(key);
    const pending = (async () => {
      try {
        const response = await fetch(`https://www.themealdb.com/api/json/v1/1/search.php?s=${encodeURIComponent(name)}`);
        if (!response.ok) return null;
        const data = await response.json();
        const meals = Array.isArray(data.meals) ? data.meals : [];
        const wanted = new Set(key.split(" ").filter(Boolean));
        let best = null, bestScore = 0;
        for (const meal of meals) {
          const candidate = normalisePhotoName(meal.strMeal);
          const words = new Set(candidate.split(" ").filter(Boolean));
          const overlap = [...wanted].filter(word => words.has(word)).length;
          const score = overlap / Math.max(1, wanted.size);
          if (candidate === key) { best = meal; bestScore = 1; break; }
          if (score > bestScore) { best = meal; bestScore = score; }
        }
        return bestScore >= 0.72 && best?.strMealThumb ? best.strMealThumb : null;
      } catch (_) { return null; }
    })();
    recipePhotoCache.set(key, pending);
    const result = await pending;
    recipePhotoCache.set(key, result);
    return result;
  }

  function loadAccurateRecipePhotos(root = $("pageContent")) {
    if (!root) return;
    root.querySelectorAll("img[data-recipe-photo]").forEach(async img => {
      if (img.dataset.photoLookup === "done" || img.dataset.photoLookup === "loading") return;
      img.dataset.photoLookup = "loading";
      const exactPhoto = await findAccurateRecipePhoto(img.dataset.recipePhoto);
      if (!img.isConnected) return;
      img.dataset.photoLookup = "done";
      if (exactPhoto) {
        img.src = exactPhoto;
        img.alt = `Photo of ${img.dataset.recipePhoto}`;
        img.closest(".recipe-card-image")?.classList.add("photo-matched");
      }
    });
  }

  function recipeCard(r) {
    const photo = recipePhoto(r);
    return `<article class="recipe-card"><div class="recipe-card-image"><img src="${photo}" data-recipe-photo="${esc(r.name)}" alt="Food photo for ${esc(r.name)}" loading="lazy"><span class="tag">${esc(r.category||"Recipe")}</span></div><div class="recipe-card-content"><div class="recipe-top"><span class="muted">◈ YOUR RECIPE</span></div><h4>${esc(r.name)}</h4><p>${esc(r.description||"A recipe in your collection.")}</p><p>◷ ${(Number(r.prep_minutes)||0)+(Number(r.cook_minutes)||0)} min · ${r.servings||1} servings</p><div class="card-actions"><button class="small-btn" data-action="view-recipe" data-id="${r.id}">View</button><button class="small-btn" data-action="edit-recipe" data-id="${r.id}">Edit</button><button class="small-btn" data-action="favourite" data-id="${r.id}">${favourites.some(f=>f.recipe_id===r.id)?"★ Saved":"☆ Save"}</button><button class="small-btn" data-action="add-to-shopping" data-id="${r.id}">Add ingredients</button></div></div></article>`;
  }

  function mbRecipeText(key) {
  const language = getMealBoardPrefs().language || "en";

  const translations = {
    en: {
      library: "Your recipe library",
      intro: "Keep the meals you love in one place.",
      add: "＋ Add recipe",
      search: "Search your recipes…",
      all: "All categories",
      breakfast: "Breakfast",
      lunch: "Lunch",
      dinner: "Dinner",
      snack: "Snack",
      dessert: "Dessert",
      other: "Other",
      empty: "No recipes yet",
      emptyDesc: "Add your own first recipe.",
      noMatch: "No matching recipes."
    },
    ar: {
      library: "مكتبة وصفاتك",
      intro: "احتفظ بوجباتك المفضلة في مكان واحد.",
      add: "＋ أضف وصفة",
      search: "ابحث في وصفاتك…",
      all: "كل الفئات",
      breakfast: "الإفطار",
      lunch: "الغداء",
      dinner: "العشاء",
      snack: "وجبة خفيفة",
      dessert: "الحلويات",
      other: "أخرى",
      empty: "لا توجد وصفات بعد",
      emptyDesc: "أضف وصفتك الأولى.",
      noMatch: "لا توجد وصفات مطابقة."
    },
    es: {
      library: "Tu biblioteca de recetas",
      intro: "Guarda tus comidas favoritas en un solo lugar.",
      add: "＋ Añadir receta",
      search: "Buscar recetas…",
      all: "Todas las categorías",
      breakfast: "Desayuno",
      lunch: "Almuerzo",
      dinner: "Cena",
      snack: "Tentempié",
      dessert: "Postre",
      other: "Otros",
      empty: "Todavía no hay recetas",
      emptyDesc: "Añade tu primera receta.",
      noMatch: "No se encontraron recetas."
    },
    fr: {
      library: "Votre bibliothèque de recettes",
      intro: "Gardez vos plats préférés au même endroit.",
      add: "＋ Ajouter une recette",
      search: "Rechercher vos recettes…",
      all: "Toutes les catégories",
      breakfast: "Petit-déjeuner",
      lunch: "Déjeuner",
      dinner: "Dîner",
      snack: "Collation",
      dessert: "Dessert",
      other: "Autre",
      empty: "Aucune recette pour le moment",
      emptyDesc: "Ajoutez votre première recette.",
      noMatch: "Aucune recette correspondante."
    },
    it: {
      library: "La tua raccolta di ricette",
      intro: "Tieni tutti i tuoi piatti preferiti in un unico posto.",
      add: "＋ Aggiungi ricetta",
      search: "Cerca le tue ricette…",
      all: "Tutte le categorie",
      breakfast: "Colazione",
      lunch: "Pranzo",
      dinner: "Cena",
      snack: "Spuntino",
      dessert: "Dessert",
      other: "Altro",
      empty: "Ancora nessuna ricetta",
      emptyDesc: "Aggiungi la tua prima ricetta.",
      noMatch: "Nessuna ricetta trovata."
    },
    de: {
      library: "Deine Rezeptsammlung",
      intro: "Bewahre deine Lieblingsgerichte an einem Ort auf.",
      add: "＋ Rezept hinzufügen",
      search: "Rezepte suchen…",
      all: "Alle Kategorien",
      breakfast: "Frühstück",
      lunch: "Mittagessen",
      dinner: "Abendessen",
      snack: "Snack",
      dessert: "Dessert",
      other: "Sonstiges",
      empty: "Noch keine Rezepte",
      emptyDesc: "Füge dein erstes Rezept hinzu.",
      noMatch: "Keine passenden Rezepte gefunden."
    }
  };

  return translations[language]?.[key] || translations.en[key] || key;
}

function renderRecipes() {
  const categories = [
    ["Breakfast", "breakfast"],
    ["Lunch", "lunch"],
    ["Dinner", "dinner"],
    ["Snack", "snack"],
    ["Dessert", "dessert"],
    ["Other", "other"]
  ];

  $("pageContent").innerHTML = `
    <div class="section-head">
      <div>
        <h3>${mbRecipeText("library")}</h3>
        <p class="muted">${mbRecipeText("intro")}</p>
      </div>
      <button class="primary" data-action="add-recipe">
        ${mbRecipeText("add")}
      </button>
    </div>

    <div class="toolbar">
      <input id="recipeSearch"
        placeholder="${mbRecipeText("search")}">

      <select id="categoryFilter">
        <option value="">${mbRecipeText("all")}</option>
        ${categories.map(([value, key]) =>
          `<option value="${value}">${mbRecipeText(key)}</option>`
        ).join("")}
      </select>
    </div>

    <div class="grid" id="recipeGrid" style="margin-top:16px">
      ${recipes.map(recipeCard).join("") || `
        <div class="empty">
          <h3>${mbRecipeText("empty")}</h3>
          <p>${mbRecipeText("emptyDesc")}</p>
        </div>
      `}
    </div>
  `;

  $("recipeSearch").addEventListener("input", filterRecipes);
  $("categoryFilter").addEventListener("change", filterRecipes);

  wirePageActions();
}

function filterRecipes() {
  const q = $("recipeSearch").value.toLowerCase();
  const c = $("categoryFilter").value;

  const arr = recipes.filter(r =>
    (r.name + " " + (r.description || "")).toLowerCase().includes(q) &&
    (!c || r.category === c)
  );

  $("recipeGrid").innerHTML = arr.map(recipeCard).join("") || `
    <div class="empty">${mbRecipeText("noMatch")}</div>
  `;

  wirePageActions();
}

  async function handleAction(action,d){
    if(action==="add-recipe")openRecipe();
    if(action==="edit-recipe")openRecipe(recipeById(d.id));
    if(action==="favourite")toggleFavourite(d.id);
    if(action==="add-to-shopping")addIngredients(d.id);
    if(action==="generate-week-shopping")generateWeeklyShopping();
    if(action==="add-shopping")openItem("shopping");
    if(action==="add-pantry")openItem("pantry");
    if(action==="delete-shopping")removeRow("shopping_items",d.id);
    if(action==="delete-pantry")removeRow("pantry_items",d.id);
    if(action==="clear-checked"){for(const x of shopping.filter(x=>x.checked))await removeRow("shopping_items",x.id);}
    if(action==="plan-meal")chooseRecipe(d.date,d.type);
    if(action==="remove-meal")removeRow("meal_entries",d.id);
    if(action==="premium-preview")say("MealBoard Plus is currently a preview. Secure subscriptions, payments and premium access have not been connected yet.");
        if(action==="toggle-premium-test"){
      const key=`mealboard-plus-test-${user.id}`;
      const enabled=localStorage.getItem(key)==="true";

      localStorage.setItem(key,String(!enabled));

      say(!enabled
        ? "MealBoard Plus test enabled!"
        : "MealBoard Plus test disabled!"
      );

      showPage("premium");
      return;
    }
    if(action==="view-recipe")viewRecipe(d.id);
    if(action==="save-recipe-details")saveRecipeDetails(d.id);
    if(action==="start-cooking-timer")startCookingTimer();
    if(action==="add-discover")addDiscoverRecipe(Number(d.index));
    if(action==="suggest-week")suggestWeek();
    if(action==="edit-expiry")editExpiry(d.id);
    if(action==="add-budget")addBudgetEntry();
    if(action==="delete-budget")deleteBudgetEntry(d.id);
    if(action==="set-budget")setWeeklyBudget();
    if(action==="create-household")createHousehold();
    if(action==="join-household")joinHousehold();
    if(action==="add-household-meal")addHouseholdMeal();
    if(action==="start-cooking")openCookingMode(d.id);
    if(action==="add-leftover")addLeftover();
    if(action==="delete-leftover")deleteLeftover(d.id);
    if(action==="leftover-to-pantry")moveLeftoverToPantry(d.id);
    if(action==="weekly-report")downloadWeeklyReport();
  }
    function openRecipe(r=null){
    $("recipeDialogTitle").textContent=r?"Edit recipe":"Add a recipe";$("recipeId").value=r?.id||"";
    $("recipeName").value=r?.name||"";$("recipeCategory").value=r?.category||"Dinner";$("recipeServings").value=r?.servings||2;
    $("prepMinutes").value=r?.prep_minutes||10;$("cookMinutes").value=r?.cook_minutes||15;
    $("recipeIngredients").value=(r?.ingredients||[]).join("\n");$("recipeInstructions").value=(r?.instructions||[]).join("\n");$("recipeDescription").value=r?.description||"";
    $("recipeDialog").showModal();
  }

  async function saveRecipe(e){
    e.preventDefault();const id=$("recipeId").value;
    const row={user_id:user.id,name:$("recipeName").value.trim(),category:$("recipeCategory").value,servings:Number($("recipeServings").value),prep_minutes:Number($("prepMinutes").value),cook_minutes:Number($("cookMinutes").value),ingredients:$("recipeIngredients").value.split("\n").map(x=>x.trim()).filter(Boolean),instructions:$("recipeInstructions").value.split("\n").map(x=>x.trim()).filter(Boolean),description:$("recipeDescription").value.trim()};
    const q=id?db().from("recipes").update(row).eq("id",id).eq("user_id",user.id):db().from("recipes").insert(row);
    const {error}=await q;if(error){say(error.message,true);return;} $("recipeDialog").close();await loadAll();say("Recipe saved.");
  }

  function openItem(mode){
    itemMode=mode;$("itemEyebrow").textContent=mode==="shopping"?"SHOPPING LIST":"PANTRY";$("itemTitle").textContent=mode==="shopping"?"Add a shopping item":"Add a pantry ingredient";$("itemName").value="";$("itemQuantity").value="";
    let expiry=$("pantryExpiryInput"); if(!expiry){const label=document.createElement("label");label.id="pantryExpiryWrap";label.innerHTML='Expiry date <input id="pantryExpiryInput" type="date">';$("itemForm").insertBefore(label,$("itemForm").querySelector(".modal-actions"));expiry=$("pantryExpiryInput");}
    $("pantryExpiryWrap").classList.toggle("hidden",mode!=="pantry");if(expiry)expiry.value="";$("itemDialog").showModal();
  }

  async function saveItem(e){
    e.preventDefault();const table=itemMode==="shopping"?"shopping_items":"pantry_items";
    const row={user_id:user.id,name:$("itemName").value.trim(),quantity:$("itemQuantity").value.trim()};
    if(itemMode==="shopping")row.list_id=await getShoppingListId();
    else if($("pantryExpiryInput")?.value)row.expires_on=$("pantryExpiryInput").value;
    const {error}=await db().from(table).insert(row);
    if(error){say(error.message,true);return;}
    $("itemDialog").close();await loadAll();
  }

  async function getShoppingListId(){
    let {data,error}=await db().from("shopping_lists").select("id").eq("user_id",user.id).limit(1).maybeSingle();
    if(error)throw error;
    if(data)return data.id;
    const res=await db().from("shopping_lists").insert({user_id:user.id,name:"My Shopping List"}).select("id").single();
    if(res.error)throw res.error;
    return res.data.id;
  }

  async function addIngredients(id){
    const r=recipeById(id);if(!r)return;
    try{
      const list_id=await getShoppingListId();
      const rows=(r.ingredients||[]).map(name=>({user_id:user.id,list_id,name,quantity:"",checked:false}));
      if(!rows.length){say("This recipe has no ingredients listed yet.");return;}
      const {error}=await db().from("shopping_items").insert(rows);
      if(error)throw error;
      await loadAll();say("Recipe ingredients added to your shopping list.");
    }catch(e){say(e.message,true);}
  }

  function splitIngredient(line) {
    const raw = String(line || "").trim();
    // Keep common recipe quantities (e.g. "200g pasta", "1 tin tomatoes") separate from the ingredient name.
    const match = raw.match(/^((?:about\s+)?\d+(?:[.,]\d+)?\s*(?:g|kg|ml|l|oz|lb|tsp|tbsp|teaspoons?|tablespoons?|cups?|cloves?|cans?|tins?|packs?|packets?|slices?|pieces?)?(?:\s+(?:of|large|small|medium))?)\s+(.+)$/i);
    if (match) return { quantity: match[1].trim(), name: match[2].trim() };
    return { quantity: "", name: raw };
  }

  function normaliseIngredient(name) {
    return String(name || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  }

  async function generateWeeklyShopping() {
    try {
      const start = startWeek(), end = new Date(start);
      end.setDate(end.getDate() + 6);
      const weekMeals = plan.filter(p => p.meal_date >= dateISO(start) && p.meal_date <= dateISO(end));
      if (!weekMeals.length) {
        say("Plan some meals for this week first, then generate your shopping list.");
        return;
      }

      const combined = new Map();
      weekMeals.forEach(meal => {
        const recipe = recipeById(meal.recipe_id);
        (recipe?.ingredients || []).forEach(line => {
          const item = splitIngredient(line);
          if (!item.name) return;
          const key = normaliseIngredient(item.name);
          if (!combined.has(key)) combined.set(key, { name: item.name, quantities: [] });
          if (item.quantity) combined.get(key).quantities.push(item.quantity);
        });
      });

      const pantryNames = new Set(pantry.map(x => normaliseIngredient(x.name)));
      const listId = await getShoppingListId();
      let added = 0, skipped = 0;

      for (const [key, item] of combined) {
        if (pantryNames.has(key)) { skipped++; continue; }
        const quantity = item.quantities.join(" + ");
        const existing = shopping.find(x => normaliseIngredient(x.name) === key);
        if (existing) {
          // Idempotent: don't append the same recipe quantities every time the generator runs.
          skipped++;
          continue;
        }
        const { error } = await db().from("shopping_items").insert({
          user_id: user.id, list_id: listId, name: item.name, quantity, checked: false
        });
        if (error) throw error;
        added++;
      }

      await loadAll();
      say(`Shopping list generated: ${added} new items added; ${skipped} pantry/already-listed items skipped.`);
    } catch (e) {
      say(e.message || "Could not generate the shopping list.", true);
    }
  }

  async function chooseRecipe(date,type){
    if(!recipes.length){say("Add a recipe first, then you can plan it.");showPage("recipes");return;}
    const choices=recipes.map((r,i)=>`${i+1}. ${r.name}`).join("\n");
    const answer=prompt(`Choose a recipe number for ${type} on ${date}:\n\n${choices}`);
    const index=Number(answer)-1;
    if(!Number.isInteger(index)||!recipes[index])return;
    const {error}=await db().from("meal_entries").insert({user_id:user.id,plan_id:await getPlanId(),recipe_id:recipes[index].id,meal_date:date,meal_type:type});
    if(error)say(error.message,true);else await loadAll();
  }

  async function getPlanId(){
    let {data,error}=await db().from("meal_plans").select("id").eq("user_id",user.id).eq("week_start",weekStart).maybeSingle();
    if(error)throw error;
    if(data)return data.id;
    const res=await db().from("meal_plans").insert({user_id:user.id,week_start:weekStart}).select("id").single();
    if(res.error)throw res.error;
    return res.data.id;
  }

  async function toggleFavourite(id){
    const found=favourites.find(f=>f.recipe_id===id);
    const q=found?db().from("favourites").delete().eq("id",found.id):db().from("favourites").insert({user_id:user.id,recipe_id:id});
    const {error}=await q;
    if(error)say(error.message,true);else await loadAll();
  }

  async function updateShopping(id,patch){
    const {error}=await db().from("shopping_items").update(patch).eq("id",id).eq("user_id",user.id);
    if(error)say(error.message,true);else await loadAll();
  }

  async function removeRow(table,id){
    const {error}=await db().from(table).delete().eq("id",id).eq("user_id",user.id);
    if(error)say(error.message,true);else await loadAll();
  }
    // --- MealBoard upgrade modules (all browser-side and Supabase-backed) ---
  const discoverIdeas = [
    {name:"Tomato & basil pasta",category:"Dinner",description:"A simple tomato pasta with fresh basil.",prep_minutes:10,cook_minutes:15,servings:2,ingredients:["200g pasta","1 tin chopped tomatoes","1 onion","1 garlic clove","Fresh basil"],instructions:["Cook the pasta according to the packet.","Soften the onion and garlic in a pan.","Add tomatoes and simmer for 10 minutes.","Stir through basil and serve with pasta."]},
    {name:"Cheesy jacket potatoes",category:"Lunch",description:"Crispy potatoes with a warm cheesy filling.",prep_minutes:5,cook_minutes:50,servings:2,ingredients:["2 baking potatoes","50g grated cheese","2 tbsp yoghurt","1 spring onion"],instructions:["Bake the potatoes until soft inside.","Cut open carefully and fluff the centres.","Add cheese, yoghurt and sliced spring onion."]},
    {name:"Banana oat pancakes",category:"Breakfast",description:"Easy pancakes made with banana and oats.",prep_minutes:5,cook_minutes:10,servings:2,ingredients:["1 banana","2 eggs","80g oats","A little oil"],instructions:["Mash the banana.","Mix with eggs and oats.","Cook small pancakes in a lightly oiled pan until set on both sides."]},
    {name:"Rainbow rice bowls",category:"Lunch",description:"Colourful rice bowls with crunchy vegetables.",prep_minutes:15,cook_minutes:12,servings:2,ingredients:["150g rice","1 carrot","1 cucumber","1 pepper","2 tbsp yoghurt"],instructions:["Cook the rice.","Chop the vegetables.","Divide rice and vegetables between bowls.","Serve with yoghurt dressing."]},
    {name:"Creamy mushroom toast",category:"Lunch",description:"Warm mushrooms served on toasted bread.",prep_minutes:5,cook_minutes:10,servings:2,ingredients:["200g mushrooms","2 slices bread","2 tbsp cream cheese","1 garlic clove"],instructions:["Toast the bread.","Cook sliced mushrooms with garlic.","Stir through cream cheese and spoon over toast."]},
    {name:"Apple cinnamon porridge",category:"Breakfast",description:"A cosy breakfast with apple and cinnamon.",prep_minutes:3,cook_minutes:7,servings:1,ingredients:["50g oats","250ml milk","1 apple","A pinch of cinnamon"],instructions:["Add oats and milk to a saucepan.","Cook gently until creamy.","Top with chopped apple and cinnamon."]}
  ];


function installUpgradeNavigation(){
  const nav = $("mainNav");

  const extraPages = [
    ["discover","✧","Discover"],
    ["budget","£","Budget"],
    ["insights","▥","Insights"],
    ["household","⌂","Household"],
    ["leftovers","♧","Leftovers"],
    ["settings","⚙","Settings"]
  ];

  extraPages.forEach(([pageName, icon, label]) => {
    if (!nav.querySelector(`[data-page="${pageName}"]`)) {
      const b = document.createElement("button");
      b.className = "nav-item";
      b.dataset.page = pageName;
      b.innerHTML = `<span>${icon}</span> ${label}`;
      nav.appendChild(b);
    }
  });

  const language = getMealBoardPrefs().language || "en";

  nav.querySelectorAll("[data-page]").forEach(button => {
    const page = button.dataset.page;
    const label = mbLanguage(page);

    if (label && button.querySelector("span")) {
      const icon = button.querySelector("span").outerHTML;
      button.innerHTML = `${icon} ${label}`;
    }
  });
}


  function installThemeControl(){
    if(!$('themeToggle')){const b=document.createElement('button');b.id='themeToggle';b.className='icon-button';b.type='button';b.title='Toggle dark mode';b.textContent='◐';$('refreshBtn').before(b);b.addEventListener('click',toggleTheme);}
    const saved=localStorage.getItem(`mealboard-theme-${user.id}`)||'light';document.body.classList.toggle('dark-mode',saved==='dark');
  }
  function toggleTheme(){const dark=!document.body.classList.contains('dark-mode');document.body.classList.toggle('dark-mode',dark);localStorage.setItem(`mealboard-theme-${user.id}`,dark?'dark':'light');}

  function viewRecipe(id){
    const r=recipeById(id);if(!r)return;
    let dialog=$('recipeViewDialog');if(!dialog){dialog=document.createElement('dialog');dialog.id='recipeViewDialog';dialog.className='modal';document.body.appendChild(dialog);}
    dialog.innerHTML=`<div class="modal-head"><div><p class="eyebrow">${esc(r.category||'RECIPE')}</p><h3>${esc(r.name)}</h3></div><button class="icon-button" type="button" data-view-close>×</button></div><p class="muted">${esc(r.description||'A recipe in your collection.')}</p><div class="recipe-meta"><span>◷ ${(Number(r.prep_minutes)||0)+(Number(r.cook_minutes)||0)} mins</span><span>♧ ${r.servings||1} servings</span></div><h4>Ingredients</h4><ul>${(r.ingredients||[]).map(x=>`<li>${esc(x)}</li>`).join('')||'<li>No ingredients added yet.</li>'}</ul><h4>Method</h4><ol>${(r.instructions||[]).map(x=>`<li>${esc(x)}</li>`).join('')||'<li>No instructions added yet.</li>'}</ol><div class="recipe-personal"><h4>Your rating & notes</h4><label>Rating <select id="recipeRating"><option value="">Not rated</option>${[1,2,3,4,5].map(n=>`<option value="${n}" ${Number(r.rating)===n?'selected':''}>${'★'.repeat(n)} (${n}/5)</option>`).join('')}</select></label><label>Personal notes <textarea id="recipePersonalNote" rows="3" maxlength="1000" placeholder="What would you change next time?">${esc(r.personal_note||'')}</textarea></label><button class="small-btn" type="button" data-action="save-recipe-details" data-id="${r.id}">Save rating & notes</button></div><div class="modal-actions"><button class="secondary" type="button" data-view-close>Close</button><button class="small-btn" type="button" data-action="start-cooking-timer">⏱ Quick timer</button><button class="primary" type="button" data-start-cooking="${r.id}">▶ Cooking Mode</button><button class="small-btn" type="button" data-view-add="${r.id}">Add ingredients to shopping</button></div>`;
    dialog.querySelectorAll('[data-view-close]').forEach(b=>b.addEventListener('click',()=>dialog.close()));dialog.querySelector('[data-view-add]').addEventListener('click',()=>{dialog.close();addIngredients(r.id);});dialog.querySelector('[data-action="save-recipe-details"]').addEventListener('click',()=>saveRecipeDetails(r.id));dialog.querySelector('[data-action="start-cooking-timer"]').addEventListener('click',startCookingTimer);dialog.querySelector('[data-start-cooking]').addEventListener('click',()=>{dialog.close();openCookingMode(r.id);});dialog.showModal();
  }

  async function saveRecipeDetails(id){
    const rating=$('recipeRating').value;const personal_note=$('recipePersonalNote').value.trim();
    const patch={rating:rating?Number(rating):null,personal_note};
    const {error}=await db().from('recipes').update(patch).eq('id',id).eq('user_id',user.id);
    if(error){say(error.message,true);return;}const r=recipeById(id);if(r)Object.assign(r,patch);say('Recipe rating and notes saved.');
  }
  function startCookingTimer(){
    const minutes=Number(prompt('How many minutes should the timer run for?','10'));
    if(!Number.isFinite(minutes)||minutes<=0||minutes>600){say('Enter a timer between 1 and 600 minutes.',true);return;}
    if(cookingTimerInterval)clearInterval(cookingTimerInterval);if(cookingTimerTimeout)clearTimeout(cookingTimerTimeout);
    const end=Date.now()+minutes*60000;const update=()=>{const left=Math.max(0,end-Date.now());const mm=Math.floor(left/60000),ss=Math.floor((left%60000)/1000);$('notice').textContent=`Cooking timer: ${mm}:${String(ss).padStart(2,'0')} remaining`; $('notice').classList.remove('hidden','error');if(left===0){clearInterval(cookingTimerInterval);cookingTimerInterval=null;$('notice').textContent='⏱ Cooking timer finished!';try{if('vibrate' in navigator)navigator.vibrate(200);}catch(_){}}};
    update();cookingTimerInterval=setInterval(update,1000);cookingTimerTimeout=setTimeout(()=>{if(cookingTimerInterval)clearInterval(cookingTimerInterval);cookingTimerInterval=null;},minutes*60000+1000);
  }


  // Cooking Mode: step-by-step view with ingredient checklist, serving scaling and timer.
  function scaleIngredient(line, factor) {
    const m = String(line || "").match(/^(\d+(?:\.\d+)?)(\s*)(.*)$/);
    if (!m || factor === 1) return line;
    const n = Number(m[1]) * factor;
    const amount = Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
    return `${amount}${m[2]}${m[3]}`;
  }

  function openCookingMode(id) {
    const r = recipeById(id);
    if (!r) return;
    let dlg = $("cookingDialog");
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.id = "cookingDialog";
      dlg.className = "modal cooking-modal";
      document.body.appendChild(dlg);
    }
    let step = 0;
    let servings = Math.max(1, Number(r.servings) || 1);
    const instructions = (r.instructions || []).filter(Boolean);
    const ingredients = (r.ingredients || []).filter(Boolean);
    const render = () => {
      const factor = servings / Math.max(1, Number(r.servings) || 1);
      const current = instructions[step] || "Add instructions to this recipe to use step-by-step Cooking Mode.";
      dlg.innerHTML = `
        <div class="cooking-head">
          <div><p class="eyebrow">MEALBOARD COOKING MODE</p><h2>${esc(r.name)}</h2><p class="muted">Take it one step at a time.</p></div>
          <button class="icon-button" type="button" data-cook-close aria-label="Close">×</button>
        </div>
        <div class="cooking-progress"><span style="width:${instructions.length ? ((step+1)/instructions.length)*100 : 0}%"></span></div>
        <div class="cooking-step-count">${instructions.length ? `STEP ${step+1} OF ${instructions.length}` : "RECIPE SETUP"}</div>
        <div class="cooking-step">${esc(current)}</div>
        <div class="cooking-controls">
          <button class="secondary" type="button" data-step-prev ${step===0?"disabled":""}>← Previous</button>
          <button class="primary" type="button" data-step-next ${!instructions.length?"disabled":""}>${step>=instructions.length-1?"Finish":"Next step →"}</button>
        </div>
        <div class="cooking-columns">
          <section class="panel">
            <div class="section-head"><h3>Ingredients</h3><label class="servings-control">Servings <input id="cookServings" type="number" min="1" max="30" value="${servings}"></label></div>
            <div class="cooking-ingredients">${ingredients.map((x,i)=>`<label class="cook-ingredient"><input type="checkbox"><span>${esc(scaleIngredient(x,factor))}</span></label>`).join("") || '<p class="muted">No ingredients listed.</p>'}</div>
          </section>
          <section class="panel cooking-timer-panel">
            <h3>Cooking timer</h3><p class="muted">Set a timer for this step or recipe.</p>
            <div class="toolbar"><input id="cookTimerMinutes" type="number" min="1" max="600" value="${Math.max(1,Number(r.cook_minutes)||10)}" aria-label="Timer minutes"><button class="primary" type="button" data-cook-timer>Start</button></div>
            <p id="cookTimerDisplay" class="cook-timer-display">Ready when you are</p>
            <p class="small-note">For hot appliances and sharp tools, ask an adult to help and follow the recipe and appliance instructions.</p>
          </section>
        </div>`;
      dlg.querySelector("[data-cook-close]").addEventListener("click",()=>dlg.close());
      dlg.querySelector("[data-step-prev]").addEventListener("click",()=>{step=Math.max(0,step-1);render();});
      dlg.querySelector("[data-step-next]").addEventListener("click",()=>{if(step<instructions.length-1){step++;render();}else{say("Recipe complete — great work!");dlg.close();}});
      dlg.querySelector("#cookServings").addEventListener("input", e => {
    const n = Number(e.target.value);

    if (!Number.isInteger(n) || n < 1 || n > 30) return;

    servings = n;

    const factor = servings / Math.max(1, Number(r.servings) || 1);

    dlg.querySelectorAll(".cook-ingredient span").forEach((span, i) => {
        span.textContent = scaleIngredient(ingredients[i], factor);
    });
});
      dlg.querySelector("[data-cook-timer]").addEventListener("click",()=>{
        const mins=Number(dlg.querySelector("#cookTimerMinutes").value);
        if(!Number.isFinite(mins)||mins<1||mins>600){say("Choose a timer between 1 and 600 minutes.",true);return;}
        if(cookingTimerInterval)clearInterval(cookingTimerInterval);
        if(cookingTimerTimeout)clearTimeout(cookingTimerTimeout);
        const display=dlg.querySelector("#cookTimerDisplay"), end=Date.now()+mins*60000;
        const tick=()=>{const left=Math.max(0,end-Date.now()),m=Math.floor(left/60000),sec=Math.floor(left%60000/1000);if(display)display.textContent=`${m}:${String(sec).padStart(2,"0")} remaining`;if(!left){clearInterval(cookingTimerInterval);cookingTimerInterval=null;if(display)display.textContent="Timer finished!";say("⏱ Cooking timer finished!");}};
        tick();cookingTimerInterval=setInterval(tick,1000);
        cookingTimerTimeout=setTimeout(()=>{if(cookingTimerInterval)clearInterval(cookingTimerInterval);cookingTimerInterval=null;},mins*60000+1100);
      });
    };
    render();
    dlg.showModal();
  }
    // Leftovers use a separate Supabase table so they don't get mixed into ordinary pantry stock.
  function renderLeftovers() {
    const soon = leftovers.filter(x=>x.expires_on && x.expires_on<=dateISO(new Date(Date.now()+2*86400000)));
    $("pageContent").innerHTML = `
      <div class="hero"><p class="eyebrow">USE IT, DON'T LOSE IT</p><h3>Make the most of leftovers.</h3><p>Keep track of saved portions and their use-by dates. Store food safely and follow trusted food-safety guidance.</p><button class="primary" data-action="add-leftover">＋ Add leftovers</button></div>
      ${soon.length?`<div class="notice expiry-notice">${soon.length} leftover item(s) have a date within the next two days. Check them before use.</div>`:""}
      <div class="panel">${leftovers.map(x=>`<div class="list-row"><div class="pantry-name"><span class="item-name">${esc(x.name)}</span><small>${esc(x.quantity||"")}${x.notes?` · ${esc(x.notes)}`:""}</small></div><span class="expiry-label">${x.expires_on?`Use by: ${esc(x.expires_on)}`:"No date set"}</span><button class="small-btn" data-action="leftover-to-pantry" data-id="${x.id}">Move to pantry</button><button class="small-btn danger" data-action="delete-leftover" data-id="${x.id}">Remove</button></div>`).join("") || '<div class="empty"><h3>No leftovers tracked</h3><p>Add saved portions so you can remember to use them.</p></div>'}</div>`;
    wirePageActions();
  }
  async function addLeftover() {
    const name=prompt("What food have you saved?");
    if(!name?.trim())return;
    const quantity=prompt("How much is left? (optional)","1 portion")||"";
    const expires_on=prompt("Use-by date (YYYY-MM-DD), if known:","");
    if(expires_on && !/^\d{4}-\d{2}-\d{2}$/.test(expires_on)){say("Enter the date as YYYY-MM-DD.",true);return;}
    const notes=prompt("Any storage notes? (optional)","")||"";
    const {error}=await db().from("leftover_items").insert({user_id:user.id,name:name.trim(),quantity:quantity.trim(),expires_on:expires_on||null,notes:notes.trim()});
    if(error){say(error.message,true);return;}
    await loadAll();showPage("leftovers");say("Leftovers saved.");
  }
  async function deleteLeftover(id) {
    const {error}=await db().from("leftover_items").delete().eq("id",id).eq("user_id",user.id);
    if(error)say(error.message,true);else{await loadAll();showPage("leftovers");}
  }
  async function moveLeftoverToPantry(id) {
    const item=leftovers.find(x=>String(x.id)===String(id));if(!item)return;
    const {error}=await db().from("pantry_items").insert({user_id:user.id,name:item.name,quantity:item.quantity||"",expires_on:item.expires_on||null});
    if(error){say(error.message,true);return;}
    await deleteLeftover(id);say("Moved to your pantry.");
  }

  function getMealStreak() {
    const days=new Set(plan.map(p=>p.meal_date));
    let cursor=new Date(today), streak=0;
    if(!days.has(dateISO(cursor))){cursor.setDate(cursor.getDate()-1);if(!days.has(dateISO(cursor)))return 0;}
    while(days.has(dateISO(cursor))){streak++;cursor.setDate(cursor.getDate()-1);}
    return streak;
  }
  function downloadWeeklyReport() {
    try {
      const start = startWeek();
      const end = new Date(start);
      end.setDate(end.getDate() + 6);

      const week = plan.filter(p =>
        p.meal_date >= dateISO(start) &&
        p.meal_date <= dateISO(end)
      );

      const lines = [
        "MealBoard Weekly Report",
        `${dateISO(start)} to ${dateISO(end)}`,
        "",
        "PLANNED MEALS",
        ...week.map(p =>
          `${p.meal_date} | ${p.meal_type} | ${recipeById(p.recipe_id)?.name || "Recipe unavailable"}`
        ),
        "",
        `Recipes saved: ${recipes.length}`,
        `Meals planned: ${week.length}`,
        `Shopping items remaining: ${shopping.filter(x => !x.checked).length}`,
        `Pantry items: ${pantry.length}`
      ];

      const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");

      a.href = url;
      a.download = `MealBoard-weekly-report-${dateISO(start)}.txt`;

      document.body.appendChild(a);
      a.click();
      a.remove();

      setTimeout(() => URL.revokeObjectURL(url), 2000);
      say("Weekly report download started!");
    } catch (error) {
      console.error("Weekly report error:", error);
      say("Could not download the weekly report.", true);
    }
  }


  function renderDiscover(){
    const q=(document.getElementById('discoverSearch')?.value||'').toLowerCase();
    const ideas=discoverIdeas.filter(r=>(r.name+' '+r.category+' '+r.ingredients.join(' ')).toLowerCase().includes(q));
    const cards=ideas.map(r=>{
      const i=discoverIdeas.indexOf(r);
      return `<article class="recipe-card"><span class="tag">${esc(r.category)}</span><h4>${esc(r.name)}</h4><p>${esc(r.description)}</p><p>◷ ${r.prep_minutes+r.cook_minutes} mins · ${r.servings} servings</p><button class="small-btn" data-action="add-discover" data-index="${i}">＋ Save recipe</button></article>`;
    }).join('')||'<div class="empty">No matching starter recipes.</div>';
    $('pageContent').innerHTML=`<div class="section-head"><div><h3>Find your next favourite</h3><p class="muted">Starter ideas you can save straight into your own recipe library.</p></div></div><div class="toolbar"><input id="discoverSearch" placeholder="Search meals or ingredients…" value="${esc(q)}"></div><div class="grid discover-grid">${cards}</div>`;
    $('discoverSearch').addEventListener('input',()=>{const v=$('discoverSearch').value;renderDiscover();$('discoverSearch').focus();$('discoverSearch').setSelectionRange(v.length,v.length);});wirePageActions();
  }
  async function addDiscoverRecipe(index){const r=discoverIdeas[index];if(!r)return;const {error}=await db().from('recipes').insert({...r,user_id:user.id});if(error)say(error.message,true);else{await loadAll();say(`${r.name} added to your recipes.`);}}

  async function savePlannedMeal(date,type,recipeId){
    try{
      const existing=plan.find(p=>p.meal_date===date && p.meal_type===type);
      const query=existing
        ? db().from('meal_entries').update({recipe_id:recipeId}).eq('id',existing.id).eq('user_id',user.id)
        : db().from('meal_entries').insert({user_id:user.id,plan_id:await getPlanId(),recipe_id:recipeId,meal_date:date,meal_type:type});
      const {error}=await query;if(error)throw error;await loadAll();say(existing?'Meal updated.':'Meal added to your planner.');
    }catch(e){say(e.message,true);}
  }
  async function suggestWeek(){
    if(!recipes.length){say('Save a few recipes first, then MealBoard can suggest a plan.');showPage('discover');return;}
    const start=startWeek();let added=0;const used=new Set(plan.filter(p=>p.meal_date>=dateISO(start)&&p.meal_date<=dateISO(new Date(start.getTime()+6*86400000))).map(p=>`${p.meal_date}|${p.meal_type}`));
    const pantrySet=new Set(pantry.map(x=>normaliseIngredient(x.name)));
    for(let day=0;day<7;day++){const d=new Date(start);d.setDate(start.getDate()+day);const date=dateISO(d),key=`${date}|Dinner`;if(used.has(key))continue;
      const ranked=recipes.map(r=>({r,score:(r.ingredients||[]).filter(line=>pantrySet.has(normaliseIngredient(splitIngredient(line).name))).length*3+Math.random()})).sort((a,b)=>b.score-a.score);
      const chosen=ranked.find(x=>!plan.some(p=>p.meal_date===date&&p.recipe_id===x.r.id))?.r||ranked[0].r;
      const result=await db().from('meal_entries').insert({user_id:user.id,plan_id:await getPlanId(),recipe_id:chosen.id,meal_date:date,meal_type:'Dinner'});if(result.error){say(result.error.message,true);return;}added++;
    }
    await loadAll();say(added?`Suggested ${added} dinner(s), prioritising ingredients in your pantry.`:'Your dinner slots are already filled.');
  }

  function editExpiry(id){const item=pantry.find(x=>String(x.id)===String(id));if(!item)return;const value=prompt(`Expiry date for ${item.name} (YYYY-MM-DD). Leave blank to clear:`,item.expires_on||'');if(value===null)return;if(value && !/^\d{4}-\d{2}-\d{2}$/.test(value)){say('Please enter the date as YYYY-MM-DD.',true);return;}db().from('pantry_items').update({expires_on:value||null}).eq('id',id).eq('user_id',user.id).then(({error})=>{if(error)say(error.message,true);else loadAll();});}

  function renderBudget(){
    const weekStartDate=startWeek(),weekEnd=new Date(weekStartDate);weekEnd.setDate(weekEnd.getDate()+6);const key=`mealboard-budget-${user.id}`;const budget=Number(localStorage.getItem(key)||'75');const week=budgetEntries.filter(x=>x.spent_on>=dateISO(weekStartDate)&&x.spent_on<=dateISO(weekEnd));const total=week.reduce((n,x)=>n+Number(x.amount||0),0);const remaining=budget-total;
    $('pageContent').innerHTML=`<div class="hero"><p class="eyebrow">WEEKLY FOOD BUDGET</p><h3>Keep your food spending in view.</h3><p>Track purchases and compare them with the weekly target you set. This is a simple tracker, not a bank connection.</p><div class="budget-total">£${total.toFixed(2)} <small>spent this week</small></div><div class="budget-progress"><span style="width:${Math.min(100,budget?total/budget*100:0)}%"></span></div><p>${remaining>=0?`£${remaining.toFixed(2)} left from your £${budget.toFixed(2)} target`:`£${Math.abs(remaining).toFixed(2)} over your £${budget.toFixed(2)} target`}</p></div><div class="panel"><div class="section-head"><div><h3>Budget settings</h3><p class="muted">Set a weekly target and record food spending.</p></div></div><div class="toolbar"><label class="inline-label">Weekly target (£)<input id="weeklyBudgetInput" type="number" min="0" step="0.01" value="${budget.toFixed(2)}"></label><button class="small-btn" data-action="set-budget">Save target</button><button class="primary" data-action="add-budget">＋ Add spending</button></div></div><div class="section-head"><h3>This week's purchases</h3></div><div class="panel">${week.map(x=>`<div class="list-row"><span class="item-name">${esc(x.description||x.category||'Food purchase')}<small>${esc(x.spent_on)}</small></span><strong>£${Number(x.amount).toFixed(2)}</strong><button class="small-btn danger" data-action="delete-budget" data-id="${x.id}">Remove</button></div>`).join('')||'<div class="empty">No spending recorded this week yet.</div>'}</div>`;wirePageActions();
  }
  function setWeeklyBudget(){const v=Number($('weeklyBudgetInput').value);if(!Number.isFinite(v)||v<0){say('Enter a valid weekly budget.',true);return;}localStorage.setItem(`mealboard-budget-${user.id}`,String(v));renderBudget();say('Weekly budget saved on this device.');}
  async function addBudgetEntry(){const description=prompt('What did you buy?');if(!description?.trim())return;const amount=Number(prompt('How much did it cost in pounds?','0'));if(!Number.isFinite(amount)||amount<=0){say('Enter an amount greater than £0.',true);return;}const spent_on=prompt('Purchase date (YYYY-MM-DD):',dateISO(new Date()))||dateISO(new Date());if(!/^\d{4}-\d{2}-\d{2}$/.test(spent_on)){say('Use YYYY-MM-DD for the date.',true);return;}const {error}=await db().from('budget_entries').insert({user_id:user.id,description:description.trim(),amount,spent_on});if(error)say(error.message,true);else await loadAll();}
  async function deleteBudgetEntry(id){const {error}=await db().from('budget_entries').delete().eq('id',id).eq('user_id',user.id);if(error)say(error.message,true);else await loadAll();}

  function renderInsights(){
    const start=startWeek(),end=new Date(start);end.setDate(end.getDate()+6);const week=plan.filter(p=>p.meal_date>=dateISO(start)&&p.meal_date<=dateISO(end));const counts={};week.forEach(p=>{const r=recipeById(p.recipe_id);if(r)counts[r.category||'Other']=(counts[r.category||'Other']||0)+1;});const top=Object.entries(counts).sort((a,b)=>b[1]-a[1])[0];const savedFav=recipes.filter(r=>favourites.some(f=>f.recipe_id===r.id));
    $('pageContent').innerHTML=`<div class="hero"><p class="eyebrow">YOUR KITCHEN, AT A GLANCE</p><h3>Your MealBoard activity.</h3><p>A simple summary based on the recipes and plans saved to your account.</p></div><div class="stats"><div class="stat-card"><span>Total recipes</span><strong>${recipes.length}</strong></div><div class="stat-card"><span>Meals planned this week</span><strong>${week.length}</strong></div><div class="stat-card"><span>Favourite recipes</span><strong>${savedFav.length}</strong></div><div class="stat-card"><span>Pantry items</span><strong>${pantry.length}</strong></div><div class="stat-card"><span>Shopping completed</span><strong>${shopping.filter(x=>x.checked).length}</strong></div><div class="stat-card"><span>Shopping remaining</span><strong>${shopping.filter(x=>!x.checked).length}</strong></div><div class="stat-card"><span>Meal-planning streak</span><strong>${getMealStreak()} days</strong></div></div><div class="section-head"><h3>Weekly report</h3><button class="primary" data-action="weekly-report">Download report</button></div><div class="panel"><h3>Meal mix this week</h3>${Object.entries(counts).map(([k,v])=>`<div class="insight-row"><span>${esc(k)}</span><div class="insight-track"><i style="width:${Math.max(5,v/Math.max(1,week.length)*100)}%"></i></div><strong>${v}</strong></div>`).join('')||'<p class="muted">Plan some meals to see your weekly breakdown.</p>'}<p class="muted">${top?`Your most-planned category this week is ${esc(top[0])}.`:''}</p></div>`;
    wirePageActions();
  }

  async function loadHousehold(){
    household=null;householdMembers=[];householdMeals=[];
    const memberships=await db().from('household_members').select('household_id,role').eq('user_id',user.id).limit(1);
    if(memberships.error||!memberships.data?.length)return;
    const hid=memberships.data[0].household_id;const [h,m,meals]=await Promise.all([db().from('households').select('*').eq('id',hid).maybeSingle(),db().from('household_members').select('user_id,role,created_at').eq('household_id',hid),db().from('household_meals').select('*').eq('household_id',hid).order('meal_date')]);
    if(!h.error)household=h.data;if(!m.error)householdMembers=m.data||[];if(!meals.error)householdMeals=meals.data||[];
  }
  function renderHousehold(){
    if(!household){$('pageContent').innerHTML=`<div class="hero"><p class="eyebrow">PLAN TOGETHER</p><h3>A shared space for your household.</h3><p>Create a household and share a simple meal board with people you trust. Your personal recipes, pantry and shopping data remain private.</p></div><div class="plans-grid"><div class="plan-card"><span class="plan-label">START A SPACE</span><h3>Create household</h3><p class="plan-desc">Create a household and get an invite code to share privately.</p><button class="primary" data-action="create-household">Create household</button></div><div class="plan-card"><span class="plan-label">JOIN A SPACE</span><h3>JOIN A SPACE</h3><p class="plan-desc">Enter an invite code shared by the household owner.</p><button class="secondary" data-action="join-household">Enter invite code</button></div></div><p class="muted small-note">Household sharing needs the included Supabase database upgrade to be installed first.</p>`;return;}
    $('pageContent').innerHTML=`<div class="hero"><p class="eyebrow">SHARED HOUSEHOLD</p><h3>${esc(household.name)}</h3><p>Invite code: <strong class="invite-code">${esc(household.invite_code)}</strong> — share this code only with people you trust.</p></div><div class="stats"><div class="stat-card"><span>Members</span><strong>${householdMembers.length}</strong></div><div class="stat-card"><span>Shared meals</span><strong>${householdMeals.length}</strong></div></div><div class="panel"><h3>Household members</h3>${householdMembers.map(m=>`<div class="list-row"><span class="item-name">${m.user_id===user.id?'You':`Member ${esc(m.user_id.slice(0,8))}`} </span><span class="tag">${esc(m.role)}</span></div>`).join('')}</div><div class="panel" style="margin-top:16px"><div class="section-head"><div><h3>Shared meal board</h3><p class="muted">Add a meal idea for everyone in your household.</p></div><button class="primary" data-action="add-household-meal">＋ Add meal</button></div>${householdMeals.map(m=>`<div class="list-row"><span class="item-name">${esc(m.meal_name)}<small>${esc(m.meal_date)} · ${esc(m.meal_type)}</small></span><span class="qty">${esc(m.notes||'')}</span></div>`).join('')||'<p class="muted">No shared meals yet.</p>'}</div>`;
  }
  async function createHousehold(){const name=prompt('Give your household a name:','Our Household');if(!name?.trim())return;const code=Math.random().toString(36).slice(2,8).toUpperCase();const {data,error}=await db().from('households').insert({name:name.trim(),invite_code:code,owner_id:user.id}).select('id').single();if(error){say(error.message,true);return;}const joined=await db().from('household_members').insert({household_id:data.id,user_id:user.id,role:'owner'});if(joined.error){say(joined.error.message,true);return;}await loadAll();showPage('household');say('Household created. Share the invite code with your household members.');}
  async function joinHousehold(){const code=prompt('Enter the household invite code:');if(!code?.trim())return;const {error}=await db().rpc('join_household',{p_invite_code:code.trim().toUpperCase()});if(error){say(error.message,true);return;}await loadAll();showPage('household');say('You joined the household.');}
  async function addHouseholdMeal(){const meal_name=prompt('Meal idea:');if(!meal_name?.trim())return;const meal_date=prompt('Date (YYYY-MM-DD):',dateISO(new Date()));if(!meal_date||!/^\d{4}-\d{2}-\d{2}$/.test(meal_date)){say('Enter the date as YYYY-MM-DD.',true);return;}const meal_type=prompt('Meal type (Breakfast, Lunch or Dinner):','Dinner')||'Dinner';const {error}=await db().from('household_meals').insert({household_id:household.id,created_by:user.id,meal_name:meal_name.trim(),meal_date,meal_type});if(error)say(error.message,true);else{await loadAll();showPage('household');}}

  
      // ==========================================
  // MEALBOARD 2.1 — SETTINGS AND PLUS
  // ==========================================

  function getMealBoardPrefs() {
    try {
      return JSON.parse(
        localStorage.getItem(`mealboard-prefs-${user.id}`) || "{}"
      );
    } catch {
      return {};
    }
  }

  function saveMealBoardPrefs(prefs) {
    localStorage.setItem(
      `mealboard-prefs-${user.id}`,
      JSON.stringify(prefs)
    );
    applyPreferences(prefs);
  }

  function applyPreferences(prefs = {}) {
    const theme = ["green", "ocean", "berry"].includes(prefs.theme)
      ? prefs.theme
      : "green";

    document.body.dataset.theme = theme;

    document.body.classList.toggle(
      "compact-mode",
      prefs.compact === true
    );

    document.body.classList.toggle(
      "reduce-motion",
      prefs.animations === false
    );
  }

  function renderPremium() {
    const enabled =
      localStorage.getItem(`mealboard-plus-test-${user.id}`) === "true";

    $("pageContent").innerHTML = `
      <div class="plus-hero">
        <div class="plus-copy">
          <p class="eyebrow">MEALBOARD PLUS</p>
          <h2>More control over your kitchen.</h2>
          <p>
            Explore extra themes, interface preferences
            and a more personalised MealBoard experience.
          </p>
        </div>
        <div class="plus-orbit">✦</div>
      </div>

      <div class="plus-feature-strip">
        <div class="plan-card">
          <h3>✦ Extra themes</h3>
          <p>Choose from Forest, Ocean and Berry colour styles.</p>
        </div>

        <div class="plan-card">
          <h3>⚙ Personalisation</h3>
          <p>Adjust your workspace and interface preferences.</p>
        </div>

        <div class="plan-card">
          <h3>◈ Interface effects</h3>
          <p>Enjoy smoother transitions and interactive effects.</p>
        </div>
      </div>

      <div class="panel plus-test-panel">
        <div>
          <p class="eyebrow">DEVELOPER TEST ACCESS</p>
          <h3>${enabled ? "Plus test access is enabled" : "Try MealBoard Plus"}</h3>
          <p class="muted">
            This is a free local test switch. It does not take payment
            or create a real subscription.
          </p>
        </div>

        <button class="primary" data-action="toggle-premium-test">
          ${enabled ? "Disable Plus test" : "Enable free Plus test"}
        </button>
      </div>
    `;

    wirePageActions();
  }

  

function renderSettings() {
  const prefs = getMealBoardPrefs();
  const plusEnabled =
    localStorage.getItem(`mealboard-plus-test-${user.id}`) === "true";

  $("pageContent").innerHTML = `
    <div class="settings-intro">
      <p class="eyebrow">YOUR WORKSPACE</p>
      <h3>Settings</h3>
      <p>Changes apply instantly and save automatically.</p>
    </div>

    <section class="settings-group">
      <div class="settings-heading">
        <div class="settings-icon">文</div>
        <div>
          <h3>Language</h3>
          <p class="muted">Choose your MealBoard language.</p>
        </div>
      </div>
      <label class="setting-row">
        <span>
          <strong>App language</strong>
          <small>Arabic enables right-to-left layout.</small>
        </span>
        <select id="settingLanguage">
          <option value="en">English</option>
          <option value="ar">العربية (Arabic)</option>
          <option value="es">Español (Spanish)</option>
          <option value="fr">Français (French)</option>
          <option value="it">Italiano (Italian)</option>
          <option value="de">Deutsch (German)</option>
        </select>
      </label>
    </section>

    <section class="settings-group">
      <div class="settings-heading">
        <div class="settings-icon">◐</div>
        <div>
          <h3>Appearance</h3>
          <p class="muted">Change the look of MealBoard.</p>
        </div>
      </div>
      <label class="setting-row">
        <span>
          <strong>Colour theme</strong>
          <small>Choose your preferred colour style.</small>
        </span>
        <select id="settingTheme">
          <option value="green">Forest green</option>
          <option value="ocean">Ocean blue</option>
          <option value="berry">Berry purple</option>
        </select>
      </label>
    </section>

    <section class="settings-group">
      <div class="settings-heading">
        <div class="settings-icon">⚙</div>
        <div>
          <h3>Workspace</h3>
          <p class="muted">Control spacing and effects.</p>
        </div>
      </div>
      <label class="setting-row">
        <span>
          <strong>Compact layout</strong>
          <small>Reduce spacing throughout the app.</small>
        </span>
        <input id="settingCompact" type="checkbox">
      </label>
      <label class="setting-row">
        <span>
          <strong>Interface animations</strong>
          <small>Enable or disable interface movement.</small>
        </span>
        <input id="settingAnimations" type="checkbox">
      </label>
    </section>

    <section class="settings-group">
      <div class="settings-heading">
        <div class="settings-icon">◈</div>
        <div>
          <h3>Account</h3>
          <p class="muted">Your MealBoard account.</p>
        </div>
      </div>
      <div class="setting-row">
        <span>
          <strong>Email address</strong>
          <small>${esc(user.email || "MealBoard member")}</small>
        </span>
      </div>
      <div class="setting-row">
        <span>
          <strong>Plus test access</strong>
          <small>${plusEnabled ? "Enabled" : "Not enabled"}</small>
        </span>
        <button class="small-btn" data-page="premium">Manage</button>
      </div>
    </section>

    <div class="card-actions">
      <button class="secondary" id="resetSettings">
        Reset preferences
      </button>
    </div>
  `;

  $("settingLanguage").value = prefs.language || "en";
  $("settingTheme").value = prefs.theme || "green";
  $("settingCompact").checked = !!prefs.compact;
  $("settingAnimations").checked = prefs.animations !== false;

  function updateSettings() {
    const updatedPrefs = {
      ...getMealBoardPrefs(),
      language: $("settingLanguage").value,
      theme: $("settingTheme").value,
      compact: $("settingCompact").checked,
      animations: $("settingAnimations").checked
    };

    saveMealBoardPrefs(updatedPrefs);
    applyMealBoardLanguage();
    installUpgradeNavigation();
    say("Settings saved automatically.");
  }

  $("settingLanguage").addEventListener("change", updateSettings);
  $("settingTheme").addEventListener("change", updateSettings);
  $("settingCompact").addEventListener("change", updateSettings);
  $("settingAnimations").addEventListener("change", updateSettings);

  $("resetSettings").addEventListener("click", () => {
    localStorage.removeItem(`mealboard-prefs-${user.id}`);
    applyPreferences({});
    applyMealBoardLanguage();
    installUpgradeNavigation();
    renderSettings();
    say("Your preferences have been reset.");
  });
}


  function showPasswordRecovery() {
  let box = document.getElementById("passwordRecovery");

  if (!box) {
    box = document.createElement("div");
    box.id = "passwordRecovery";

    box.style.cssText = `
      position:fixed;
      inset:0;
      z-index:99999;
      display:flex;
      align-items:center;
      justify-content:center;
      padding:20px;
      background:rgba(0,0,0,.65);
    `;

    box.innerHTML = `
      <form id="passwordRecoveryForm"
        style="
          width:100%;
          max-width:420px;
          padding:30px;
          border-radius:20px;
          background:white;
          color:#17251d;
          box-shadow:0 20px 60px rgba(0,0,0,.25);
        ">

        <h2>Reset your password</h2>
        <p>Choose a new password for your MealBoard account.</p>

        <label>New password</label>
        <input id="newRecoveryPassword"
          type="password"
          minlength="8"
          required
          autocomplete="new-password"
          style="width:100%;padding:12px;margin:8px 0 16px">

        <label>Confirm password</label>
        <input id="confirmRecoveryPassword"
          type="password"
          minlength="8"
          required
          autocomplete="new-password"
          style="width:100%;padding:12px;margin:8px 0 16px">

        <button class="primary" type="submit">
          Save new password
        </button>

        <p id="recoveryMessage"></p>
      </form>
    `;

    document.body.appendChild(box);

    document.getElementById("passwordRecoveryForm")
      .addEventListener("submit", async e => {
        e.preventDefault();

        const password =
          document.getElementById("newRecoveryPassword").value;

        const confirm =
          document.getElementById("confirmRecoveryPassword").value;

        const message = document.getElementById("recoveryMessage");

        if (password.length < 8) {
          message.textContent = "Use at least 8 characters.";
          return;
        }

        if (password !== confirm) {
          message.textContent = "The passwords do not match.";
          return;
        }

        const button = e.target.querySelector("button");
        button.disabled = true;
        message.textContent = "Updating password...";

        const { error } = await db().auth.updateUser({
          password
        });

        button.disabled = false;

        if (error) {
          message.textContent = error.message;
          return;
        }

        message.textContent = "Password updated successfully!";

        setTimeout(async () => {
          box.remove();
          await db().auth.signOut();
          $("authMessage").textContent =
            "Your password has been changed. You can now log in.";
        }, 1200);
      });
  }

  box.style.display = "flex";
}

function applyMealBoardLanguage() {
  const language = getMealBoardPrefs().language || "en";

  document.documentElement.lang = language;
  document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
}
  init();
})();
