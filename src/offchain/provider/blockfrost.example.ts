import "dotenv/config";
import { BlockfrostPluts } from "@harmoniclabs/blockfrost-pluts";

const projectId = process.env.BLOCKFROST_PROJECT_ID_PREPROD;
if (!projectId) throw new Error("BLOCKFROST_PROJECT_ID_PREPROD is not set");

export const blockfrost = new BlockfrostPluts({
    projectId
});
