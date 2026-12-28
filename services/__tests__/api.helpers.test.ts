import { safeApiCall, safeApiCallSingle } from "../api.helpers";

// Mock global withRetry so it just returns or throws immediately
jest.mock("../api.helpers", () => {
    const originalModule = jest.requireActual("../api.helpers");
    return {
        ...originalModule,
        // Mock withRetry if needed, but since it's not exported we can just mock axios/api
    };
});

describe("safeApiCall and safeApiCallSingle", () => {
    it("preserves 409 DUPLICATE_DEAL", async () => {
        const mockFn = jest.fn().mockRejectedValue({
            response: {
                status: 409,
                data: {
                    success: false,
                    error: "An active deal already exists",
                    code: "DUPLICATE_DEAL"
                }
            }
        });

        const res = await safeApiCall(mockFn);
        expect(res.httpStatus).toBe(409);
        expect(res.backendCode).toBe("DUPLICATE_DEAL");
        expect(res.backendError).toBe("An active deal already exists");
        expect(res.error).toBe("An active deal already exists");
    });

    it("preserves 503 INVENTORY_WRITE_LOCK_ACTIVE", async () => {
        const mockFn = jest.fn().mockRejectedValue({
            response: {
                status: 503,
                data: {
                    success: false,
                    message: "Maintenance",
                    error: "INVENTORY_WRITE_LOCK_ACTIVE"
                }
            }
        });

        const res = await safeApiCall(mockFn);
        expect(res.httpStatus).toBe(503);
        expect(res.backendCode).toBe("INVENTORY_WRITE_LOCK_ACTIVE");
        expect(res.backendMessage).toBe("Maintenance");
    });

    it("handles successful list response", async () => {
        const mockFn = jest.fn().mockResolvedValue({
            data: { records: [{ id: 1 }] }
        });
        const res = await safeApiCall(mockFn);
        expect(res.data).toEqual([{ id: 1 }]);
        expect(res.error).toBeNull();
    });
    
    it("handles HTTP 400", async () => {
        const mockFn = jest.fn().mockRejectedValue({
            response: {
                status: 400,
                data: {
                    success: false,
                    message: "Bad request"
                }
            }
        });
        const res = await safeApiCall(mockFn);
        expect(res.httpStatus).toBe(400);
        expect(res.error).toBe("Bad request");
    });
    
    it("handles network failure", async () => {
        const mockFn = jest.fn().mockRejectedValue({
            message: "Network Error"
        });
        const res = await safeApiCall(mockFn);
        expect(res.error).toBe("Network Error");
        expect(res.httpStatus).toBeUndefined();
    });
});
