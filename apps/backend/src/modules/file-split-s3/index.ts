import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import SplitS3FileService from "./service"

/** F16: public and private files in their own buckets (lib/file-storage.ts). */
export default ModuleProvider(Modules.FILE, { services: [SplitS3FileService] })
