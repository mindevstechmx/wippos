//! Dominio de ventas: reglas puras y servicio de registro.

mod rules;
mod service;

pub use rules::ReturnCheckItem;
pub use rules::SaleStockItem;
pub use rules::assert_stock_for_sale;
pub use rules::assert_valid_return_quantities;
pub use service::CREDIT_PAYMENT_METHOD;
pub use service::NewSale;
pub use service::NewSaleItem;
pub use service::create_sale;
