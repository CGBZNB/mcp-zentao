/**
 * 禅道旧版API (11.x版本)
 * 使用Session认证方式
 */
import { Bug, BugStatus, Task, Story, StoryStatus, TestCase, TestCaseStatus, TestResult, TestTask, CreateTestCaseRequest, TestRunRequest, Product, TaskUpdate, BugResolution, ActionRecord } from './types.js';
import { ZentaoConfig } from './config.js';
export declare class ZentaoLegacyAPI {
    private config;
    private client;
    private sessionId;
    private sessionCreatedAt;
    private loginLock;
    /** 超过该时长主动续期，避免撞上禅道默认 24 分钟会话过期 */
    private static readonly SESSION_MAX_AGE;
    /** 会话失效时最多重新登录次数 */
    private static readonly MAX_RELOGIN;
    constructor(config: ZentaoConfig);
    /**
     * 获取一个全新的 SessionID（无缓存）
     */
    private fetchSessionId;
    /**
     * 登录（纯临时会话）
     * 关键：不传 keepLogin[]，避免覆盖 PC 端「保持登录」的长期凭据
     */
    private doLogin;
    private isSessionStale;
    /**
     * 确保已登录；并发调用共享同一个登录 Promise，避免互相把 sessionId 换掉
     */
    private ensureLoggedIn;
    /**
     * 强制重新登录
     */
    private forceReLogin;
    /**
     * 检测响应是否为会话过期
     * 只有整段响应是「跳转登录页的 HTML/脚本」才判定，
     * 避免需求正文里含 <script> 时被误判为过期
     */
    private isSessionExpired;
    /**
     * 发起请求（带自动重试）
     */
    private request;
    /**
     * POST请求（带自动重试）
     */
    private postRequest;
    /**
     * 获取产品列表
     */
    getProducts(): Promise<Product[]>;
    /**
     * 获取产品的模块树
     * @param productId 产品ID
     * @returns 模块树对象，key是模块ID，value是模块名称
     */
    getProductModules(productId: number): Promise<Record<string, string>>;
    /**
     * 获取我的任务列表
     */
    getMyTasks(): Promise<Task[]>;
    /**
     * 获取任务详情
     */
    getTaskDetail(taskId: number): Promise<Task>;
    /**
     * 获取我的Bug列表
     */
    getMyBugs(): Promise<Bug[]>;
    /**
     * 获取产品的Bug列表（支持分页和模块过滤）
     * @param productId 产品ID
     * @param status Bug状态（可选）
     * @param moduleId 模块ID（可选），当提供时，只获取该模块下的Bug
     */
    getProductBugs(productId: number, status?: BugStatus, moduleId?: number): Promise<Bug[]>;
    /**
     * 获取Bug详情
     */
    getBugDetail(bugId: number): Promise<Bug>;
    /**
     * 清洗禅道富文本为纯文本
     * 禅道 comment/desc 常含 HTML 标签与转义实体
     */
    private stripHtml;
    /**
     * 解析 view 接口顶层 actions 字段为标准化记录
     * @param rawActions 禅道返回的 actions（对象或数组）
     * @param users 用户名 -> 真实姓名 映射
     */
    private parseActions;
    /**
     * 获取任务的备注/操作历史
     * 禅道 task-view 接口顶层 actions 字段包含全部操作记录与备注
     * @param taskId 任务ID
     * @param onlyComments 仅返回有备注内容的记录（默认 true）
     */
    getTaskActions(taskId: number, onlyComments?: boolean): Promise<ActionRecord[]>;
    /**
     * 获取Bug的备注/操作历史
     * 禅道 bug-view 接口顶层 actions 字段包含全部操作记录与备注
     * @param bugId Bug ID
     * @param onlyComments 仅返回有备注内容的记录（默认 true）
     */
    getBugActions(bugId: number, onlyComments?: boolean): Promise<ActionRecord[]>;
    /**
     * 更新任务
     */
    updateTask(taskId: number, update: TaskUpdate): Promise<Task>;
    /**
     * 完成任务
     */
    finishTask(taskId: number, update: TaskUpdate): Promise<void>;
    /**
     * 解决Bug
     */
    resolveBug(bugId: number, resolution: BugResolution): Promise<void>;
    /**
     * 指派Bug给指定处理人
     * @param bugId Bug ID
     * @param assignedTo 处理人的禅道账号（用户名），不是中文姓名
     * @param comment 指派备注（可选）
     */
    assignBug(bugId: number, assignedTo: string, comment?: string): Promise<void>;
    /**
     * 获取产品的需求列表（支持分页，自动获取所有需求）
     * @param productId 产品ID
     * @param status 需求状态（可选）
     * @param moduleId 模块ID（可选），当提供时，只获取该模块下的需求
     */
    getProductStories(productId: number, status?: StoryStatus, moduleId?: number): Promise<Story[]>;
    /**
     * 获取需求详情
     */
    getStoryDetail(storyId: number): Promise<Story>;
    /**
     * 根据图片 src 构造候选下载地址
     * 禅道 11.x 的 src 可能自带部署前缀（如 /zentao/www/file-read-1.png），
     * 而 ZENTAO_URL 也可能带部署路径（如 http://host/zentao/www），不能简单字符串拼接。
     */
    buildImageCandidates(imageUrl: string): string[];
    /**
     * 下载需求/Bug 中的图片文件
     * 带 URL 候选回退 + 内容校验：非图片（如 HTML 错误页）直接抛错，不返回假图片
     */
    downloadStoryImage(imageUrl: string): Promise<Buffer>;
    /**
     * 提取需求描述中的所有图片URL
     */
    extractImageUrls(spec: string): string[];
    /**
     * 提取需求描述中的文件ID
     */
    extractFileIds(spec: string): string[];
    /**
     * 搜索需求（通过关键字）
     * 由于禅道11.3的搜索API权限限制，我们通过获取所有产品的需求然后本地过滤
     *
     * 搜索范围：
     * - 如果指定 productId：搜索该产品的所有需求（全量）
     * - 如果未指定 productId：搜索所有产品的所有需求（全量）
     *
     * 优化：
     * 1. 支持分词搜索（将关键字拆分为多个词进行匹配）
     * 2. 增强匹配逻辑（标题、描述、模块名、产品名）
     * 3. 智能排序（匹配度评分：标题完全匹配 > 标题包含 > 描述匹配 > 其他字段匹配）
     * 4. 如果列表接口的spec不完整，对标题匹配的需求进行深度搜索（获取详情）
     * 5. 支持时间范围过滤（按创建时间 openedDate）
     */
    searchStories(keyword: string, options?: {
        productId?: number;
        status?: StoryStatus;
        limit?: number;
        deepSearch?: boolean;
        startDate?: string;
        endDate?: string;
    }): Promise<Story[]>;
    /**
     * 分词：将关键字拆分为多个词
     * 支持中英文混合，中文按字符拆分，英文按单词拆分
     */
    private splitKeywords;
    /**
     * 按时间范围过滤需求
     * @param stories 需求列表
     * @param startDate 开始时间（可选，格式：YYYY-MM-DD 或 YYYY-MM-DD HH:mm:ss）
     * @param endDate 结束时间（可选，格式：YYYY-MM-DD 或 YYYY-MM-DD HH:mm:ss）
     * @returns 过滤后的需求列表
     */
    private filterByDateRange;
    /**
     * 解析日期字符串
     * 支持格式：YYYY-MM-DD 或 YYYY-MM-DD HH:mm:ss
     */
    private parseDate;
    /**
     * 计算匹配度评分
     * 评分规则：
     * - 标题完全匹配：100分
     * - 标题包含关键字：80分
     * - 标题包含部分关键字（分词匹配）：60分
     * - 描述包含关键字：40分
     * - 描述包含部分关键字：20分
     * - 模块名/产品名匹配：10分
     */
    private calculateMatchScore;
    /**
     * 按产品名称搜索需求
     */
    searchStoriesByProductName(productName: string, keyword: string, options?: {
        status?: StoryStatus;
        limit?: number;
    }): Promise<{
        product: Product;
        stories: Story[];
    }[]>;
    /**
     * 获取产品的测试用例列表
     * @param productId 产品ID
     * @param status 用例状态
     * @param moduleId 模块ID（可选）
     */
    getProductTestCases(productId: number, status?: TestCaseStatus, moduleId?: number): Promise<TestCase[]>;
    /**
     * 获取测试用例详情
     */
    getTestCaseDetail(caseId: number): Promise<TestCase>;
    /**
     * 创建测试用例
     */
    createTestCase(testCase: CreateTestCaseRequest): Promise<number>;
    /**
     * 获取需求的测试用例
     */
    getStoryTestCases(storyId: number): Promise<TestCase[]>;
    /**
     * 获取测试单列表
     */
    getTestTasks(productId?: number): Promise<TestTask[]>;
    /**
     * 获取测试单详情
     */
    getTestTaskDetail(taskId: number): Promise<TestTask>;
    /**
     * 获取测试单的测试结果
     */
    getTestTaskResults(taskId: number): Promise<TestResult[]>;
    /**
     * 执行测试用例
     */
    runTestCase(taskId: number, testRun: TestRunRequest): Promise<void>;
    /**
     * 获取需求关联的 Bug 列表
     */
    getStoryRelatedBugs(storyId: number): Promise<Bug[]>;
    /**
     * 获取 Bug 关联的需求
     */
    getBugRelatedStory(bugId: number): Promise<Story | null>;
}
