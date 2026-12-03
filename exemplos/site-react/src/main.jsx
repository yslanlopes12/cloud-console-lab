import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter, Link, NavLink, Route, Routes, useParams } from "react-router-dom";
import "./style.css";

const products = [
  { id: "caderno-pausa", type: "book", name: "Caderno Pausa", category: "Caderno pautado", price: 4200, description: "Caderno A5 de capa dura com 96 páginas pautadas." },
  { id: "bloco-plano", type: "pad", name: "Bloco Plano", category: "Bloco quadriculado", price: 2850, description: "Bloco A6 com 60 folhas quadriculadas e destacáveis." },
  { id: "marcadores-ritmo", type: "tabs", name: "Marcadores Ritmo", category: "Marcadores adesivos", price: 1900, description: "Três cores de marcadores reposicionáveis para organizar páginas." },
];
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const price = cents => currency.format(cents / 100);
const productPath = id => "/produto/" + id;

function Artwork({ type }) {
  return <div className={`art ${type}`} aria-hidden="true"><span /></div>;
}

function Catalog() {
  return <>
    <div className="intro"><h1>Catálogo</h1><p>Papelaria para planejar, anotar e organizar.</p></div>
    <div className="grid">{products.map(product => <article className="product" key={product.id}>
      <Artwork type={product.type} />
      <div className="product-copy">
        <p>{product.category}</p>
        <h2><Link to={productPath(product.id)}>{product.name}</Link></h2>
        <strong>{price(product.price)}</strong>
      </div>
    </article>)}</div>
  </>;
}

function Product({ cart, changeQuantity }) {
  const { id } = useParams();
  const product = products.find(item => item.id === id);
  if (!product) return <NotFound />;
  const quantity = cart[id] ?? 0;
  return <>
    <Link to="/catalogo">Voltar ao catálogo</Link>
    <article className="detail">
      <Artwork type={product.type} />
      <div>
        <p>{product.category}</p>
        <h1>{product.name}</h1>
        <p>{product.description}</p>
        <p className="total">{price(product.price)}</p>
        <button type="button" onClick={() => changeQuantity(id, 1)}>Adicionar ao carrinho</button>
        <p id="product-feedback" role="status">{quantity > 0 && `No carrinho: ${quantity}`}</p>
      </div>
    </article>
  </>;
}

function Cart({ cart, changeQuantity }) {
  const items = products.filter(product => cart[product.id]);
  const total = items.reduce((sum, product) => sum + product.price * cart[product.id], 0);
  return <>
    <h1>Carrinho</h1>
    {items.length ? <>
      <ul className="cart-list">{items.map(product => <li key={product.id}>
        <div><Link to={productPath(product.id)}>{product.name}</Link><p>{cart[product.id]} × {price(product.price)}</p></div>
        <button className="secondary" type="button" aria-label={`Retirar uma unidade de ${product.name}`}
          onClick={() => changeQuantity(product.id, -1)}>Retirar 1</button>
      </li>)}</ul>
      <p className="total" role="status">Total de {price(total)}</p>
    </> : <p>Seu carrinho está vazio.</p>}
    <Link to="/catalogo">Voltar ao catálogo</Link>
  </>;
}

function NotFound() {
  return <><h1>Página não encontrada</h1><Link to="/catalogo">Voltar ao catálogo</Link></>;
}

function App() {
  const [cart, setCart] = useState({});
  const count = Object.values(cart).reduce((sum, quantity) => sum + quantity, 0);

  function changeQuantity(id, delta) {
    setCart(current => ({ ...current, [id]: Math.max(0, (current[id] ?? 0) + delta) }));
  }

  return <HashRouter>
    <header className="topbar">
      <Link className="brand" to="/">Papel de Oficina</Link>
      <nav aria-label="Loja">
        <NavLink to="/catalogo">Catálogo</NavLink>
        <NavLink to="/carrinho">Carrinho <span id="cart-count">{count}</span></NavLink>
      </nav>
    </header>
    <main>
      <Routes>
        <Route path="/" element={<Catalog />} />
        <Route path="/catalogo" element={<Catalog />} />
        <Route path="/produto/:id" element={<Product cart={cart} changeQuantity={changeQuantity} />} />
        <Route path="/carrinho" element={<Cart cart={cart} changeQuantity={changeQuantity} />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </main>
  </HashRouter>;
}

createRoot(document.getElementById("root")).render(<App />);
