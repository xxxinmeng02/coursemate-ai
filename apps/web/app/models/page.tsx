import { pageTitle } from "../server-language";
import ModelList from "./list";

export const generateMetadata = () => pageTitle("连接大模型");

export default function ModelsPage() {
  return <ModelList />;
}
