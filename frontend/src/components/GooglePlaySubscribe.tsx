import React from "react";

// Non-Android platforms (web / iOS): Google Play Billing is unavailable, render nothing.
export default function GooglePlaySubscribe(_props: { onSuccess?: () => void }) {
  return null;
}
