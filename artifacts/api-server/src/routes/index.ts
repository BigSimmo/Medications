import { Router, type IRouter } from "express";
import healthRouter from "./health";
import drugsRouter from "./drugs";
import converterQuickrefRouter from "./converter-quickref";

const router: IRouter = Router();

router.use(healthRouter);
router.use(drugsRouter);
router.use(converterQuickrefRouter);

export default router;
