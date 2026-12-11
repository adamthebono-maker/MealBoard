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

  $("logoutBtn").addEventListener("click", async()=>{ await db().auth.signOut(); user=null; $("appView").classList.add("hidden"); $("authView").classList.remove("hidden"); });
  $("refreshBtn").addEventListener("click", loadAll);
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
