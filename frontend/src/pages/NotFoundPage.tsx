import { Button, PageHeader } from "@rudehn/ui";
import { House } from "lucide-react";
import { Link, useLocation } from "react-router-dom";

import { PAGE_HEADER } from "../components/shell/styles";

/**
 * What an address that matches no page shows: a mistyped link, an old
 * bookmark, or a page that has gone (the styleguide). Inside the shell, so the
 * sections are still there to go on from, and with a way Home besides.
 */
export default function NotFoundPage() {
  const { pathname } = useLocation();
  return (
    <>
      <PageHeader
        className={PAGE_HEADER}
        title="Nothing here"
        description={`The address ${pathname} does not match a page in Rude Food.`}
      />
      <Button render={<Link to="/" />}>
        <House aria-hidden="true" />
        Go to Home
      </Button>
    </>
  );
}
