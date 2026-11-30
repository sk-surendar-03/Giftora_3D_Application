// Central feature flags for the customer frontend.
// Flip a flag to true to surface the feature in the UI.
export const FEATURES = {
  // Phone & Pen Stand customiser — commented out / disabled per client scope.
  standCustomiser: false,
  // Lithophane Lamp Creator (/lithophane-lamp). Set to false to hide the page, hub card and footer link.
  lithophaneLamp: true,
}

// Which lamp shapes customers can pick. Only the cylinder is launched; add ids here as each
// shape gets its Lithobox screen (flat, frame, box, arc, polygon, lampshade, ornament, ball, heart).
export const LAMP_ENABLED_SHAPES = ['cylinder']
