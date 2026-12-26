import { pageTitle } from "../server-language";
import Focus from "./focus";

export const generateMetadata = () => pageTitle("专注");

export default function Page() {
  return <Focus />;
}
