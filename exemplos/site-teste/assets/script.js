const products = [
  { id: "caderno-pausa", type: "book", name: "Caderno Pausa", category: "Caderno pautado", price: 4200, description: "Caderno A5 de capa dura com 96 páginas pautadas para anotações do dia a dia." },
  { id: "bloco-plano", type: "pad", name: "Bloco Plano", category: "Bloco quadriculado", price: 2850, description: "Bloco A6 com 60 folhas destacáveis e quadriculadas para rascunhos e listas." },
  { id: "marcadores-ritmo", type: "tabs", name: "Marcadores Ritmo", category: "Marcadores adesivos", price: 1900, description: "Três cores de marcadores reposicionáveis para organizar páginas e separar assuntos." },
];
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const price = cents => currency.format(cents / 100);
const view = document.querySelector("#view");
const feedback = document.querySelector("#feedback");
const cartCount = document.querySelector("#cart-count");
const catalogLink = document.querySelector("#catalog-link");
const cartLink = document.querySelector("#cart-link");
const storageKey = "papel-de-oficina-cart";
const cart = new Map();

try {
  const stored = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
  for (const { id } of products) {
    const quantity = stored?.[id];
    if (Number.isSafeInteger(quantity) && quantity > 0 && quantity <= 99) cart.set(id, quantity);
  }
} catch {
  // The current page can still hold a cart if storage is unavailable.
}

function updateCart(id, change) {
  const quantity = Math.min(99, (cart.get(id) ?? 0) + change);
  if (quantity > 0) cart.set(id, quantity);
  else cart.delete(id);
  try {
    localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(cart)));
  } catch {
    // Keep the in-memory cart usable.
  }
  updateCount();
}

function updateCount() {
  cartCount.textContent = [...cart.values()].reduce((sum, quantity) => sum + quantity, 0);
}

function artwork(product) {
  return `<div class="art ${product.type}" aria-hidden="true"><span></span></div>`;
}

function catalog() {
  return `<div class="intro"><h1>Catálogo</h1><p>Papelaria para planejar, anotar e organizar.</p></div>
    <div class="grid">${products.map(product => `<article class="product">
      ${artwork(product)}
      <div class="product-copy"><p>${product.category}</p>
      <h2><a href="#/produto/${product.id}">${product.name}</a></h2>
      <strong>${price(product.price)}</strong></div>
    </article>`).join("")}</div>`;
}

function productPage(product) {
  return `<a href="#/catalogo">Voltar ao catálogo</a>
    <article class="detail">
      ${artwork(product)}
      <div><p>${product.category}</p><h1>${product.name}</h1>
        <p>${product.description}</p>
        <p class="total">${price(product.price)}</p>
        <button type="button" data-add="${product.id}">Adicionar ao carrinho</button>
        <p id="product-feedback" aria-hidden="true"></p>
      </div>
    </article>`;
}

function cartPage() {
  const selected = products.filter(({ id }) => cart.has(id));
  const total = selected.reduce((sum, product) => sum + product.price * cart.get(product.id), 0);
  if (!selected.length) return '<h1>Carrinho</h1><p>Seu carrinho está vazio.</p><a href="#/catalogo">Ir ao catálogo</a>';
  return `<h1>Carrinho</h1><ul class="cart-list">${selected.map(product => `
    <li><div><a href="#/produto/${product.id}">${product.name}</a>
    <p>${cart.get(product.id)} × ${price(product.price)}</p></div>
    <button type="button" class="secondary" data-remove="${product.id}" aria-label="Retirar uma unidade de ${product.name}">Retirar 1</button></li>
  `).join("")}</ul>
    <p class="total">Total de ${price(total)}</p>
    <a href="#/catalogo">Continuar comprando</a>`;
}

function render(moveFocus = false) {
  const route = location.hash.slice(1) || "/";
  const product = products.find(({ id }) => route === "/produto/" + id);
  const showCatalog = route === "/" || route === "/catalogo";
  if (showCatalog || product) catalogLink.setAttribute("aria-current", "page");
  else catalogLink.removeAttribute("aria-current");
  if (route === "/carrinho") cartLink.setAttribute("aria-current", "page");
  else cartLink.removeAttribute("aria-current");

  if (product) view.innerHTML = productPage(product);
  else if (showCatalog) view.innerHTML = catalog();
  else if (route === "/carrinho") view.innerHTML = cartPage();
  else view.innerHTML = '<h1>Página não encontrada</h1><a href="#/catalogo">Voltar ao catálogo</a>';

  document.title = view.querySelector("h1").textContent + " · Papel de Oficina";
  if (moveFocus) view.focus();
}

view.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.dataset.add) {
    const id = button.dataset.add;
    const limitReached = cart.get(id) === 99;
    if (!limitReached) updateCart(id, 1);
    const message = limitReached ? "Limite de 99 unidades atingido." : "Adicionado ao carrinho.";
    feedback.textContent = message;
    document.querySelector("#product-feedback").textContent = message;
  }
  if (button.dataset.remove) {
    updateCart(button.dataset.remove, -1);
    render();
    const matchingButton = [...view.querySelectorAll("[data-remove]")].find(item => item.dataset.remove === button.dataset.remove);
    (matchingButton ?? view.querySelector("a")).focus();
    feedback.textContent = "Uma unidade retirada do carrinho.";
  }
});

addEventListener("hashchange", () => render(true));
updateCount();
render();
