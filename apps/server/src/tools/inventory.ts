const inventory = [
  { name: "Milk", price: 30, quantity: 12 },
  { name: "Bread", price: 40, quantity: 5 },
  { name: "Eggs", price: 7, quantity: 30 },
];

export function lookupInventory(productName) {
  const searchName = productName.trim().toLowerCase();

  const product = inventory.find((item) =>
    item.name.toLowerCase().includes(searchName),
  );

  if (!product) {
    return {
      found: false,
      message: `I couldn't find ${productName} in the shop inventory.`,
    };
  }

  return {
    found: true,
    name: product.name,
    price: product.price,
    quantity: product.quantity,
    inStock: product.quantity > 0,
  };
}