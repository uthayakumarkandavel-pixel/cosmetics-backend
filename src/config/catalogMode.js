function customerProductFilter() {
  return process.env.DEMO_CATALOG_ENABLED === 'true' && process.env.NODE_ENV !== 'production'
    ? 'p.is_demo=TRUE'
    : 'p.is_demo=FALSE AND p.is_approved=TRUE';
}

module.exports = { customerProductFilter };
